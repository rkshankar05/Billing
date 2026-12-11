import uuid
import pytest
from fastapi.testclient import TestClient

from app.core.config import settings
from app.main import app


@pytest.fixture(autouse=True)
def _offline_otp_preview(monkeypatch):
    monkeypatch.setattr(settings, 'RESEND_API_KEY', '')
    monkeypatch.setattr(settings, 'OTP_ALLOW_DEV_PREVIEW', True)


def test_full_billing_flow_and_role_isolation():
    idemp_key = f'pytest-{uuid.uuid4()}'
    with TestClient(app) as client:
        h = client.get('/api/health')
        assert h.status_code == 200
        assert h.json()['status'] == 'ok'

        # Login as Admin
        res = client.post('/api/auth/login', json={'identifier': 'admin', 'password': 'password'})
        assert res.status_code == 200
        admin_token = res.json()['accessToken']
        assert 'vyapar_refresh_token' in res.cookies

        # Refresh works via cookie
        ref = client.post('/api/auth/refresh')
        assert ref.status_code == 200
        assert ref.json()['user']['username'] == 'admin'

        # Admin sees costPrice & integrations status
        prods = client.get(
            '/api/products?q=Classmate',
            headers={'Authorization': f'Bearer {admin_token}'},
        )
        assert prods.status_code == 200
        item = prods.json()['items'][0]
        assert item['costPrice'] is not None
        initial_stock = item['stockQty']

        integ = client.get(
            '/api/system/integrations',
            headers={'Authorization': f'Bearer {admin_token}'},
        )
        assert integ.status_code == 200
        assert 'databaseEngine' in integ.json()

        # Idempotent bill creation
        bill_payload = {
            'idempotencyKey': idemp_key,
            'items': [
                {
                    'productId': item['id'],
                    'name': item['name'],
                    'unit': item['unit'],
                    'quantity': 2,
                    'unitPrice': item['sellingPrice'],
                    'taxPercent': item['taxPercent'],
                    'discountMode': 'amount',
                    'discountValue': '0',
                }
            ],
            'billDiscountMode': 'amount',
            'billDiscountValue': '0',
            'customerName': '',
            'customerMobile': '',
            'paymentMethod': 'cash',
            'cashReceived': '200',
        }
        b1 = client.post(
            '/api/bills',
            json=bill_payload,
            headers={
                'Authorization': f'Bearer {admin_token}',
                'Idempotency-Key': idemp_key,
            },
        )
        assert b1.status_code == 200
        b2 = client.post(
            '/api/bills',
            json=bill_payload,
            headers={
                'Authorization': f'Bearer {admin_token}',
                'Idempotency-Key': idemp_key,
            },
        )
        assert b2.status_code == 200
        assert b1.json()['id'] == b2.json()['id']

        prods_after = client.get(
            '/api/products?q=Classmate',
            headers={'Authorization': f'Bearer {admin_token}'},
        )
        assert prods_after.json()['items'][0]['stockQty'] == initial_stock - 2

        # Cashier role isolation
        cres = client.post('/api/auth/login', json={'identifier': 'cashier', 'password': 'password'})
        assert cres.status_code == 200
        cashier_token = cres.json()['accessToken']

        c_prods = client.get(
            '/api/products?q=Classmate',
            headers={'Authorization': f'Bearer {cashier_token}'},
        )
        assert c_prods.json()['items'][0]['costPrice'] is None

        c_bills = client.get(
            '/api/bills',
            headers={'Authorization': f'Bearer {cashier_token}'},
        )
        assert c_bills.json()['items'][0]['grossProfit'] is None

        c_settings = client.put(
            '/api/settings',
            json={'shopName': 'Hacked'},
            headers={'Authorization': f'Bearer {cashier_token}'},
        )
        assert c_settings.status_code == 403


def test_mobile_and_gmail_signup_multi_shop_and_media_upload(monkeypatch):
    mobile = f'98{uuid.uuid4().int % 100000000:08d}'
    gmail = f'shop{uuid.uuid4().hex[:6]}@gmail.com'

    with TestClient(app) as client:
        # 1. Signup via Mobile Number with OTP
        otp1 = client.post('/api/auth/otp/request', json={'identifier': f'+91 {mobile}', 'purpose': 'signup'})
        assert otp1.status_code == 200
        code1 = otp1.json()['devPreviewCode']
        assert len(code1) == 6

        s1 = client.post(
            '/api/auth/signup',
            json={
                'ownerName': 'Vikram Patel',
                'shopName': 'Patel Medicals',
                'identifier': f'+91 {mobile}',
                'password': 'secret123',
                'shopCategory': 'pharmacy',
                'otpCode': code1,
            },
        )
        assert s1.status_code == 200
        token1 = s1.json()['accessToken']
        assert s1.json()['user']['mobile'] == mobile
        assert s1.json()['user']['role'] == 'admin'

        # Duplicate mobile blocked
        s1_dup = client.post(
            '/api/auth/signup',
            json={
                'ownerName': 'Dup',
                'shopName': 'Dup Shop',
                'identifier': mobile,
                'password': 'secret123',
                'shopCategory': 'pharmacy',
                'otpCode': code1,
            },
        )
        assert s1_dup.status_code == 409

        # New shop is isolated (0 products initially)
        prods1 = client.get('/api/products', headers={'Authorization': f'Bearer {token1}'})
        assert prods1.status_code == 200
        assert prods1.json()['total'] == 0

        # 2. Signup via Gmail with OTP
        otp2 = client.post('/api/auth/otp/request', json={'identifier': gmail, 'purpose': 'signup'})
        assert otp2.status_code == 200
        code2 = otp2.json()['devPreviewCode']

        s2 = client.post(
            '/api/auth/signup',
            json={
                'ownerName': 'Meera Joshi',
                'shopName': 'Joshi Books',
                'identifier': gmail,
                'password': 'secret123',
                'shopCategory': 'books',
                'otpCode': code2,
            },
        )
        assert s2.status_code == 200
        token2 = s2.json()['accessToken']
        assert s2.json()['user']['email'] == gmail

        # Login via Gmail works
        login_g = client.post(
            '/api/auth/login',
            json={'identifier': gmail, 'password': 'secret123'},
        )
        assert login_g.status_code == 200

        # 3. Admin adds a Cashier inside Joshi Books
        staff = client.post(
            '/api/users',
            json={
                'name': 'Raju Cashier',
                'identifier': f'raju.{uuid.uuid4().hex[:5]}@gmail.com',
                'password': 'cashier123',
                'canEditPrice': False,
            },
            headers={'Authorization': f'Bearer {token2}'},
        )
        assert staff.status_code == 200
        assert staff.json()['role'] == 'cashier'

        # 4. Media Upload (local inline WebP fallback when Cloudinary unset)
        monkeypatch.setattr(settings, 'CLOUDINARY_URL', '')
        monkeypatch.setattr(settings, 'CLOUDINARY_CLOUD_NAME', '')
        monkeypatch.setattr(settings, 'CLOUDINARY_API_KEY', '')
        monkeypatch.setattr(settings, 'CLOUDINARY_API_SECRET', '')
        up = client.post(
            '/api/media/upload',
            files={'file': ('item.webp', b'RIFF....WEBP', 'image/webp')},
            headers={'Authorization': f'Bearer {token2}'},
        )
        assert up.status_code == 200
        assert up.json()['storage'] == 'inline_webp'
        assert up.json()['url'].startswith('data:image/webp;base64,')


def test_supabase_and_cloudinary_url_parsing(monkeypatch):
    orig_db = settings.DATABASE_URL
    orig_cld = settings.CLOUDINARY_URL
    try:
        settings.DATABASE_URL = 'postgresql://postgres:pw@aws-0-ap-south-1.pooler.supabase.com:6543/postgres'
        converted = settings.sqlalchemy_database_url
        assert converted.startswith('postgresql+psycopg://')
        assert 'sslmode=require' in converted
        assert settings.is_supabase_db is True

        settings.CLOUDINARY_URL = 'cloudinary://my_key:my_secret@my_cloud'
        assert settings.resolved_cloudinary() == ('my_cloud', 'my_key', 'my_secret')
        assert settings.is_cloudinary_configured is True
    finally:
        settings.DATABASE_URL = orig_db
        settings.CLOUDINARY_URL = orig_cld


def test_cloudinary_signed_upload(monkeypatch):
    import httpx
    from app.services import cloudinary_service

    class FakeResp:
        def raise_for_status(self):
            return None

        def json(self):
            return {
                'secure_url': 'https://res.cloudinary.com/demo/image/upload/v1/item.webp',
                'public_id': 'vyaparbill/products/shop-demo/item',
            }

    captured = {}

    async def fake_post(self, url, data=None, files=None):
        captured['url'] = url
        captured['data'] = data
        return FakeResp()

    monkeypatch.setattr(settings, 'CLOUDINARY_URL', 'cloudinary://key123:secret456@demo_cloud')
    monkeypatch.setattr(httpx.AsyncClient, 'post', fake_post)

    with TestClient(app) as client:
        login_res = client.post('/api/auth/login', json={'identifier': 'admin', 'password': 'password'})
        token = login_res.json()['accessToken']

        res = client.post(
            '/api/media/upload',
            files={'file': ('item.webp', b'RIFF....WEBP', 'image/webp')},
            headers={'Authorization': f'Bearer {token}'},
        )
        assert res.status_code == 200
        body = res.json()
        assert body['storage'] == 'cloudinary'
        assert body['url'] == 'https://res.cloudinary.com/demo/image/upload/v1/item.webp'
        assert body['publicId'] == 'vyaparbill/products/shop-demo/item'
        assert 'demo_cloud' in captured['url']
        assert captured['data']['api_key'] == 'key123'
        assert len(captured['data']['signature']) == 40
        # Verify signature matches SHA-1 helper
        expected_sig = cloudinary_service._cloudinary_signature(
            {'folder': captured['data']['folder'], 'timestamp': captured['data']['timestamp']},
            'secret456',
        )
        assert captured['data']['signature'] == expected_sig


def test_multi_shop_owner_custom_categories_and_zero_due_cleanup():
    from datetime import datetime, timedelta, timezone
    from app.db.models import Bill
    from app.db.session import SessionLocal

    gmail = f'multi{uuid.uuid4().hex[:6]}@gmail.com'
    with TestClient(app) as client:
        # 1. Owner signs up with custom shop type & OTP
        otp = client.post('/api/auth/otp/request', json={'identifier': gmail, 'purpose': 'signup'})
        assert otp.status_code == 200
        s1 = client.post(
            '/api/auth/signup',
            json={
                'ownerName': 'Anil Kumar',
                'shopName': 'Anil Electronics',
                'identifier': gmail,
                'password': 'password123',
                'shopCategory': 'Mobile Repair & Accessories',
                'otpCode': otp.json()['devPreviewCode'],
            },
        )
        assert s1.status_code == 200
        token_shop1 = s1.json()['accessToken']
        shop1_id = s1.json()['user']['shopId']

        # Create custom category product in Shop 1
        p1 = client.post(
            '/api/products',
            json={
                'name': 'USB-C Fast Cable',
                'category': 'Chargers & Cables',
                'productType': 'Mobile Repair & Accessories',
                'unit': 'pcs',
                'sellingPrice': '250.00',
                'stockQty': 20,
                'taxPercent': '18',
            },
            headers={'Authorization': f'Bearer {token_shop1}'},
        )
        assert p1.status_code == 200

        cats = client.get(
            '/api/products/categories',
            headers={'Authorization': f'Bearer {token_shop1}'},
        )
        assert 'Chargers & Cables' in cats.json()

        # 2. Same owner creates Shop 2 and switches to it
        s2 = client.post(
            '/api/shops',
            json={
                'shopName': 'Anil Bakery',
                'shopCategory': 'Bakery & Dairy',
                'copyFromCurrentShop': True,
            },
            headers={'Authorization': f'Bearer {token_shop1}'},
        )
        assert s2.status_code == 200
        token_shop2 = s2.json()['accessToken']
        shop2_id = s2.json()['user']['shopId']
        assert shop2_id != shop1_id

        shops_list = client.get('/api/shops', headers={'Authorization': f'Bearer {token_shop2}'})
        assert len(shops_list.json()) == 2

        # Shop 2 has empty inventory (isolated from Shop 1)
        p_shop2 = client.get('/api/products', headers={'Authorization': f'Bearer {token_shop2}'})
        assert p_shop2.json()['total'] == 0

        # Switch back to Shop 1
        sw = client.post(
            '/api/auth/switch-shop',
            json={'shopId': shop1_id},
            headers={'Authorization': f'Bearer {token_shop2}'},
        )
        assert sw.status_code == 200
        token_back = sw.json()['accessToken']
        p_back = client.get('/api/products', headers={'Authorization': f'Bearer {token_back}'})
        assert p_back.json()['total'] == 1

        # 3. Full customer history (Cash + Credit) & zero-due cleanup
        cash_bill = client.post(
            '/api/bills',
            json={
                'idempotencyKey': f'cash-{uuid.uuid4()}',
                'items': [
                    {
                        'productId': p1.json()['id'],
                        'name': 'USB-C Fast Cable',
                        'unit': 'pcs',
                        'quantity': 1,
                        'unitPrice': '250.00',
                        'taxPercent': '18',
                    }
                ],
                'customerName': 'Cash Buyer',
                'customerMobile': '9811111111',
                'paymentMethod': 'cash',
                'cashReceived': '250',
            },
            headers={'Authorization': f'Bearer {token_back}'},
        )
        assert cash_bill.status_code == 200
        cash_cust_id = cash_bill.json()['customerId']

        credit_bill = client.post(
            '/api/bills',
            json={
                'idempotencyKey': f'cred-{uuid.uuid4()}',
                'items': [
                    {
                        'productId': p1.json()['id'],
                        'name': 'USB-C Fast Cable',
                        'unit': 'pcs',
                        'quantity': 1,
                        'unitPrice': '250.00',
                        'taxPercent': '18',
                    }
                ],
                'customerName': 'Credit Buyer',
                'customerMobile': '9822222222',
                'paymentMethod': 'credit',
                'cashReceived': '0',
            },
            headers={'Authorization': f'Bearer {token_back}'},
        )
        assert credit_bill.status_code == 200
        credit_cust_id = credit_bill.json()['customerId']

        # Cash customer still shows full bill history
        hist_cash = client.get(
            f'/api/customers/{cash_cust_id}/ledger',
            headers={'Authorization': f'Bearer {token_back}'},
        )
        assert len(hist_cash.json()['bills']) == 1

        # Backdate both bills 45 days and run 30-day zero-due cleanup
        with SessionLocal() as db:
            old_dt = datetime.now(timezone.utc) - timedelta(days=45)
            for bid in (cash_bill.json()['id'], credit_bill.json()['id']):
                b = db.get(Bill, bid)
                if b:
                    b.created_at = old_dt
            db.commit()

        clean_res = client.post(
            '/api/customers/cleanup-history',
            json={'retentionDays': 30},
            headers={'Authorization': f'Bearer {token_back}'},
        )
        assert clean_res.status_code == 200
        assert clean_res.json()['clearedBills'] == 1
        assert clean_res.json()['skippedDueCustomers'] == 1

        # Cash customer history cleared, Credit customer untouched, Bill History still has both bills!
        hist_cash_after = client.get(
            f'/api/customers/{cash_cust_id}/ledger',
            headers={'Authorization': f'Bearer {token_back}'},
        )
        assert len(hist_cash_after.json()['bills']) == 0

        hist_credit_after = client.get(
            f'/api/customers/{credit_cust_id}/ledger',
            headers={'Authorization': f'Bearer {token_back}'},
        )
        assert len(hist_credit_after.json()['bills']) == 1

        all_bills = client.get('/api/bills', headers={'Authorization': f'Bearer {token_back}'})
        assert all_bills.json()['total'] == 2


def test_otp_login_password_reset_and_real_gst_invoice():
    gmail = f'gst{uuid.uuid4().hex[:6]}@gmail.com'
    with TestClient(app) as client:
        # Signup without OTP is rejected
        no_otp = client.post(
            '/api/auth/signup',
            json={
                'ownerName': 'Sita',
                'shopName': 'Sita Mart',
                'identifier': gmail,
                'password': 'password123',
                'shopCategory': 'General Retail',
            },
        )
        assert no_otp.status_code == 400

        # Request OTP & Signup
        otp_signup = client.post('/api/auth/otp/request', json={'identifier': gmail, 'purpose': 'signup'})
        assert otp_signup.status_code == 200
        s_res = client.post(
            '/api/auth/signup',
            json={
                'ownerName': 'Sita',
                'shopName': 'Sita Mart',
                'identifier': gmail,
                'password': 'password123',
                'shopCategory': 'General Retail',
                'otpCode': otp_signup.json()['devPreviewCode'],
            },
        )
        assert s_res.status_code == 200

        # Login with OTP
        otp_login_req = client.post('/api/auth/otp/request', json={'identifier': gmail, 'purpose': 'login'})
        assert otp_login_req.status_code == 200
        login_res = client.post(
            '/api/auth/otp/login',
            json={'identifier': gmail, 'otpCode': otp_login_req.json()['devPreviewCode']},
        )
        assert login_res.status_code == 200
        token = login_res.json()['accessToken']

        # Reset Password with OTP
        otp_reset_req = client.post(
            '/api/auth/otp/request',
            json={'identifier': gmail, 'purpose': 'reset_password'},
        )
        assert otp_reset_req.status_code == 200
        reset_res = client.post(
            '/api/auth/password/reset',
            json={
                'identifier': gmail,
                'otpCode': otp_reset_req.json()['devPreviewCode'],
                'newPassword': 'newpassword99',
            },
        )
        assert reset_res.status_code == 200
        pw_login = client.post(
            '/api/auth/login',
            json={'identifier': gmail, 'password': 'newpassword99'},
        )
        assert pw_login.status_code == 200

        # Configure real GST invoice settings
        upd_set = client.put(
            '/api/settings',
            json={
                'gstin': '27ABCDE1234F1Z5',
                'upiId': 'sitamart@okaxis',
                'invoicePrefix': 'GST-',
                'showGstBreakdown': True,
                'showAmountInWords': True,
                'showHsnOnInvoice': True,
            },
            headers={'Authorization': f'Bearer {token}'},
        )
        assert upd_set.status_code == 200
        assert upd_set.json()['invoicePrefix'] == 'GST-'
        assert upd_set.json()['upiId'] == 'sitamart@okaxis'

        # Create Product with HSN
        prod = client.post(
            '/api/products',
            json={
                'name': 'Paracetamol 650mg',
                'hsnCode': '3004',
                'category': 'Medicines',
                'productType': 'Pharmacy / Medical',
                'unit': 'strip',
                'sellingPrice': '32.00',
                'costPrice': '20.00',
                'taxPercent': '12',
                'stockQty': 50,
                'minStockAlert': 5,
            },
            headers={'Authorization': f'Bearer {token}'},
        )
        assert prod.status_code == 200
        assert prod.json()['hsnCode'] == '3004'

        # Create Bill and verify custom invoicePrefix + HSN
        bill = client.post(
            '/api/bills',
            json={
                'idempotencyKey': f'gst-bill-{uuid.uuid4()}',
                'items': [
                    {
                        'productId': prod.json()['id'],
                        'name': prod.json()['name'],
                        'hsnCode': prod.json()['hsnCode'],
                        'unit': 'strip',
                        'quantity': 2,
                        'unitPrice': '32.00',
                        'taxPercent': '12',
                        'discountMode': 'amount',
                        'discountValue': '0',
                    }
                ],
                'paymentMethod': 'upi',
            },
            headers={'Authorization': f'Bearer {token}'},
        )
        assert bill.status_code == 200
        assert bill.json()['billNumber'].startswith('GST-')
        assert bill.json()['items'][0]['hsnCode'] == '3004'


def test_billing_cannot_exceed_stock_and_saas_category_isolation():
    with TestClient(app) as client:
        # 1. Create a Grocery SaaS shop via OTP
        email = f'grocery-{uuid.uuid4().hex[:6]}@gmail.com'
        otp_req = client.post(
            '/api/auth/otp/request',
            json={'identifier': email, 'purpose': 'signup'},
        )
        assert otp_req.status_code == 200
        otp_code = otp_req.json()['devPreviewCode']

        signup = client.post(
            '/api/auth/signup',
            json={
                'ownerName': 'Vikram',
                'shopName': 'Vikram Kirana',
                'identifier': email,
                'password': 'password123',
                'shopCategory': 'Grocery / Kirana',
                'otpCode': otp_code,
            },
        )
        assert signup.status_code == 200
        token = signup.json()['accessToken']

        # 2. Verify strict shop-only categories: new Grocery shop starts with 0 categories (no starter/other options)
        cats = client.get('/api/products/categories', headers={'Authorization': f'Bearer {token}'})
        assert cats.status_code == 200
        assert cats.json() == []

        # Create shop's own categories & verify duplicate check
        cat_create = client.post(
            '/api/products/categories',
            json={'name': 'Grocery'},
            headers={'Authorization': f'Bearer {token}'},
        )
        assert cat_create.status_code == 200
        assert cat_create.json()['categories'] == ['Grocery']

        dup_cat = client.post(
            '/api/products/categories',
            json={'name': 'grocery'},
            headers={'Authorization': f'Bearer {token}'},
        )
        assert dup_cat.status_code == 409

        cats_after = client.get('/api/products/categories', headers={'Authorization': f'Bearer {token}'})
        assert cats_after.json() == ['Grocery']
        assert 'General Retail' not in cats_after.json()
        assert 'Medicines' not in cats_after.json()
        assert 'Books' not in cats_after.json()
        assert 'Hardware' not in cats_after.json()

        # 3. Create product with stockQty = 5
        prod = client.post(
            '/api/products',
            json={
                'name': 'Toor Dal 1kg',
                'sellingPrice': '160.00',
                'costPrice': '130.00',
                'stockQty': 5,
                'unit': 'kg',
                'category': 'Grocery',
                'productType': 'Grocery / Kirana',
                'taxPercent': '5',
                'minStockAlert': 2,
            },
            headers={'Authorization': f'Bearer {token}'},
        )
        assert prod.status_code == 200
        pid = prod.json()['id']

        # 4. Attempt to bill 6 kg (> 5 in inventory) -> must be rejected with 400
        over_bill = client.post(
            '/api/bills',
            json={
                'idempotencyKey': f'over-bill-{uuid.uuid4()}',
                'items': [
                    {
                        'productId': pid,
                        'name': 'Toor Dal 1kg',
                        'unit': 'kg',
                        'quantity': 6,
                        'unitPrice': '160.00',
                        'taxPercent': '5',
                        'discountMode': 'amount',
                        'discountValue': '0',
                    }
                ],
                'paymentMethod': 'cash',
            },
            headers={'Authorization': f'Bearer {token}'},
        )
        assert over_bill.status_code == 400
        assert 'Insufficient stock' in over_bill.json()['detail']

        # 5. Billing 5 kg (= stockQty) succeeds and leaves 0 stock
        ok_bill = client.post(
            '/api/bills',
            json={
                'idempotencyKey': f'ok-bill-{uuid.uuid4()}',
                'items': [
                    {
                        'productId': pid,
                        'name': 'Toor Dal 1kg',
                        'unit': 'kg',
                        'quantity': 5,
                        'unitPrice': '160.00',
                        'taxPercent': '5',
                        'discountMode': 'amount',
                        'discountValue': '0',
                    }
                ],
                'paymentMethod': 'cash',
            },
            headers={'Authorization': f'Bearer {token}'},
        )
        assert ok_bill.status_code == 200

        # 6. Billing 1 kg when stock is 0 -> rejected with 400
        empty_bill = client.post(
            '/api/bills',
            json={
                'idempotencyKey': f'empty-bill-{uuid.uuid4()}',
                'items': [
                    {
                        'productId': pid,
                        'name': 'Toor Dal 1kg',
                        'unit': 'kg',
                        'quantity': 1,
                        'unitPrice': '160.00',
                        'taxPercent': '5',
                        'discountMode': 'amount',
                        'discountValue': '0',
                    }
                ],
                'paymentMethod': 'cash',
            },
            headers={'Authorization': f'Bearer {token}'},
        )
        assert empty_bill.status_code == 400
        assert 'out of stock' in empty_bill.json()['detail']

        # 7. Shop defaultGstPercent & company logoUrl persistence
        upd = client.put(
            '/api/settings',
            json={
                'defaultGstPercent': '18',
                'logoUrl': 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=',
                'logoPublicId': 'vyaparbill/logo-demo',
            },
            headers={'Authorization': f'Bearer {token}'},
        )
        assert upd.status_code == 200
        assert upd.json()['defaultGstPercent'] == '18'
        assert upd.json()['logoUrl'].startswith('data:image/webp;base64,')
        assert upd.json()['logoPublicId'] == 'vyaparbill/logo-demo'


def test_deployment_otp_never_leaks_and_strict_inventory_isolation(monkeypatch):
    with TestClient(app) as client:
        # 1. With OTP_ALLOW_DEV_PREVIEW=False (deployment default) and no Resend key, OTP request must return 503 (never leak OTP)
        monkeypatch.setattr(settings, 'OTP_ALLOW_DEV_PREVIEW', False)
        monkeypatch.setattr(settings, 'RESEND_API_KEY', '')
        blocked = client.post(
            '/api/auth/otp/request',
            json={'identifier': f'deploy-{uuid.uuid4().hex[:6]}@gmail.com', 'purpose': 'signup'},
        )
        assert blocked.status_code == 503

        # 2. Re-enable offline dev preview to sign up Shop A & Shop B and verify zero cross-shop inventory leakage
        monkeypatch.setattr(settings, 'OTP_ALLOW_DEV_PREVIEW', True)
        email_a = f'shopa-{uuid.uuid4().hex[:6]}@gmail.com'
        otp_a = client.post('/api/auth/otp/request', json={'identifier': email_a, 'purpose': 'signup'}).json()['devPreviewCode']
        token_a = client.post(
            '/api/auth/signup',
            json={
                'ownerName': 'Owner A',
                'shopName': 'Shop A Pharmacy',
                'identifier': email_a,
                'password': 'password123',
                'shopCategory': 'Pharmacy / Medical',
                'otpCode': otp_a,
            },
        ).json()['accessToken']

        prod_a = client.post(
            '/api/products',
            json={
                'name': 'Shop A Exclusive Med',
                'sellingPrice': '99.00',
                'stockQty': 10,
                'unit': 'strip',
                'category': 'Medicines',
                'productType': 'Pharmacy / Medical',
                'taxPercent': '5',
                'minStockAlert': 2,
            },
            headers={'Authorization': f'Bearer {token_a}'},
        )
        assert prod_a.status_code == 200
        pid_a = prod_a.json()['id']

        email_b = f'shopb-{uuid.uuid4().hex[:6]}@gmail.com'
        otp_b = client.post('/api/auth/otp/request', json={'identifier': email_b, 'purpose': 'signup'}).json()['devPreviewCode']
        token_b = client.post(
            '/api/auth/signup',
            json={
                'ownerName': 'Owner B',
                'shopName': 'Shop B Books',
                'identifier': email_b,
                'password': 'password123',
                'shopCategory': 'Books',
                'otpCode': otp_b,
            },
        ).json()['accessToken']

        # Shop B has 0 products — never sees Shop A's or Demo shop's inventory
        list_b = client.get('/api/products', headers={'Authorization': f'Bearer {token_b}'})
        assert list_b.status_code == 200
        assert list_b.json()['total'] == 0
        assert list_b.json()['items'] == []

        # Shop B cannot modify Shop A's product by ID
        cross = client.put(
            f'/api/products/{pid_a}',
            json={
                'name': 'Hacked',
                'sellingPrice': '1.00',
                'stockQty': 1,
                'unit': 'pcs',
                'category': 'Books',
                'productType': 'Books',
                'taxPercent': '0',
                'minStockAlert': 1,
            },
            headers={'Authorization': f'Bearer {token_b}'},
        )
        assert cross.status_code == 404

        # 4. Billing with per-item taxInclusive=False (Excl. GST) adds tax on top for that item
        excl_bill = client.post(
            '/api/bills',
            json={
                'idempotencyKey': f'excl-gst-{uuid.uuid4()}',
                'items': [
                    {
                        'productId': pid_a,
                        'name': 'Shop A Exclusive Med',
                        'unit': 'strip',
                        'quantity': 1,
                        'unitPrice': '100.00',
                        'taxPercent': '10',
                        'discountMode': 'amount',
                        'discountValue': '0',
                        'taxInclusive': False,
                    }
                ],
                'paymentMethod': 'cash',
            },
            headers={'Authorization': f'Bearer {token_a}'},
        )
        assert excl_bill.status_code == 200
        assert excl_bill.json()['taxableTotal'] == '100.00'
        assert excl_bill.json()['taxTotal'] == '10.00'
        assert excl_bill.json()['grandTotal'] == '110.00'


def test_category_crud_isolation_and_clear_shop_db_data():
    with TestClient(app) as client:
        # 1. Create Shop A and Shop B
        email_a = f'cata-{uuid.uuid4().hex[:6]}@gmail.com'
        otp_a = client.post(
            '/api/auth/otp/request', json={'identifier': email_a, 'purpose': 'signup'}
        ).json()['devPreviewCode']
        token_a = client.post(
            '/api/auth/signup',
            json={
                'ownerName': 'Shop A Owner',
                'shopName': 'Shop A Electronics',
                'identifier': email_a,
                'password': 'password123',
                'shopCategory': 'Electronics & Mobile',
                'otpCode': otp_a,
            },
        ).json()['accessToken']

        email_b = f'catb-{uuid.uuid4().hex[:6]}@gmail.com'
        otp_b = client.post(
            '/api/auth/otp/request', json={'identifier': email_b, 'purpose': 'signup'}
        ).json()['devPreviewCode']
        token_b = client.post(
            '/api/auth/signup',
            json={
                'ownerName': 'Shop B Owner',
                'shopName': 'Shop B Bakery',
                'identifier': email_b,
                'password': 'password123',
                'shopCategory': 'Bakery & Dairy',
                'otpCode': otp_b,
            },
        ).json()['accessToken']

        # Both shops start with zero categories
        assert client.get('/api/products/categories', headers={'Authorization': f'Bearer {token_a}'}).json() == []
        assert client.get('/api/products/categories', headers={'Authorization': f'Bearer {token_b}'}).json() == []

        # Shop A creates categories (including '&' and '/' characters) and products
        c1 = client.post(
            '/api/products/categories',
            json={'name': 'Chargers & Cables'},
            headers={'Authorization': f'Bearer {token_a}'},
        )
        assert c1.status_code == 200
        c2 = client.post(
            '/api/products/categories',
            json={'name': 'Audio / Earphones'},
            headers={'Authorization': f'Bearer {token_a}'},
        )
        assert c2.status_code == 200

        prod_a = client.post(
            '/api/products',
            json={
                'name': 'Type-C Cable',
                'sellingPrice': '199.00',
                'costPrice': '90.00',
                'stockQty': 10,
                'unit': 'pcs',
                'category': 'Chargers & Cables',
                'productType': 'Electronics & Mobile',
                'taxPercent': '18',
                'minStockAlert': 2,
            },
            headers={'Authorization': f'Bearer {token_a}'},
        )
        assert prod_a.status_code == 200
        prod_a_id = prod_a.json()['id']

        # Shop B creates its own category and product
        prod_b = client.post(
            '/api/products',
            json={
                'name': 'Multigrain Bread',
                'sellingPrice': '55.00',
                'stockQty': 12,
                'unit': 'pack',
                'category': 'Fresh Breads',
                'productType': 'Bakery & Dairy',
                'taxPercent': '5',
                'minStockAlert': 2,
            },
            headers={'Authorization': f'Bearer {token_b}'},
        )
        assert prod_b.status_code == 200

        # Strictly isolated categories per shop
        assert client.get('/api/products/categories', headers={'Authorization': f'Bearer {token_a}'}).json() == [
            'Chargers & Cables',
            'Audio / Earphones',
        ]
        assert client.get('/api/products/categories', headers={'Authorization': f'Bearer {token_b}'}).json() == [
            'Fresh Breads'
        ]

        # Delete category 'Chargers & Cables' in Shop A -> removed from categories & cleared on product
        del_cat = client.delete(
            '/api/products/categories',
            params={'name': 'Chargers & Cables'},
            headers={'Authorization': f'Bearer {token_a}'},
        )
        assert del_cat.status_code == 200
        assert del_cat.json()['deleted'] == 'Chargers & Cables'
        assert del_cat.json()['clearedProducts'] == 1
        assert del_cat.json()['categories'] == ['Audio / Earphones']

        # Product still exists in Shop A with cleared category
        prods_a_after_del = client.get('/api/products', headers={'Authorization': f'Bearer {token_a}'}).json()
        assert prods_a_after_del['total'] == 1
        assert prods_a_after_del['items'][0]['category'] == ''

        # Deleting missing category -> 404
        assert (
            client.delete(
                '/api/products/categories',
                params={'name': 'NonExistent'},
                headers={'Authorization': f'Bearer {token_a}'},
            ).status_code
            == 404
        )

        # Add bill, held bill, purchase, and cashier to Shop A before clearing DB data
        bill_a = client.post(
            '/api/bills',
            json={
                'idempotencyKey': f'clear-bill-{uuid.uuid4()}',
                'items': [
                    {
                        'productId': prod_a_id,
                        'name': 'Type-C Cable',
                        'unit': 'pcs',
                        'quantity': 1,
                        'unitPrice': '199.00',
                        'taxPercent': '18',
                    }
                ],
                'customerName': 'Walkin Buyer',
                'customerMobile': '9812345670',
                'paymentMethod': 'credit',
                'cashReceived': '0',
            },
            headers={'Authorization': f'Bearer {token_a}'},
        )
        assert bill_a.status_code == 200

        held_a = client.post(
            '/api/held-bills',
            json={
                'id': f'held-{uuid.uuid4().hex[:6]}',
                'label': 'Draft #1',
                'cart': {'items': []},
                'heldAt': '2026-12-11T10:00:00Z',
            },
            headers={'Authorization': f'Bearer {token_a}'},
        )
        assert held_a.status_code == 200

        pur_a = client.post(
            '/api/purchases',
            json={
                'supplierName': 'Cable Corp',
                'invoiceRef': 'SUP-1',
                'items': [
                    {
                        'productId': prod_a_id,
                        'productName': 'Type-C Cable',
                        'quantity': 5,
                        'costPrice': '90.00',
                    }
                ],
            },
            headers={'Authorization': f'Bearer {token_a}'},
        )
        assert pur_a.status_code == 200

        cashier_email = f'cashier-{uuid.uuid4().hex[:6]}@gmail.com'
        staff_res = client.post(
            '/api/users',
            json={
                'name': 'Counter Cashier',
                'identifier': cashier_email,
                'password': 'password123',
                'canEditPrice': False,
            },
            headers={'Authorization': f'Bearer {token_a}'},
        )
        assert staff_res.status_code == 200

        cashier_token = client.post(
            '/api/auth/login',
            json={'identifier': cashier_email, 'password': 'password123'},
        ).json()['accessToken']

        # Cashier cannot delete category or clear DB data
        assert (
            client.delete(
                '/api/products/categories',
                params={'name': 'Audio / Earphones'},
                headers={'Authorization': f'Bearer {cashier_token}'},
            ).status_code
            == 403
        )
        assert (
            client.post(
                '/api/system/clear-data',
                json={'confirmText': 'CLEAR', 'includeStaff': False},
                headers={'Authorization': f'Bearer {cashier_token}'},
            ).status_code
            == 403
        )

        # Wrong confirmation string rejected with 400
        assert (
            client.post(
                '/api/system/clear-data',
                json={'confirmText': 'NOPE', 'includeStaff': False},
                headers={'Authorization': f'Bearer {token_a}'},
            ).status_code
            == 400
        )

        # Clear Shop A DB data (keeping staff)
        cleared = client.post(
            '/api/system/clear-data',
            json={'confirmText': 'CLEAR', 'includeStaff': False},
            headers={'Authorization': f'Bearer {token_a}'},
        )
        assert cleared.status_code == 200
        body = cleared.json()
        assert body['clearedProducts'] == 1
        assert body['clearedBills'] == 1
        assert body['clearedCustomers'] == 1
        assert body['clearedPurchases'] == 1
        assert body['clearedHeldBills'] == 1
        assert body['clearedCategories'] == 1
        assert body['clearedStaff'] == 0

        # Verify Shop A is completely empty while Admin & Cashier remain
        assert client.get('/api/products', headers={'Authorization': f'Bearer {token_a}'}).json()['total'] == 0
        assert client.get('/api/products/categories', headers={'Authorization': f'Bearer {token_a}'}).json() == []
        assert client.get('/api/bills', headers={'Authorization': f'Bearer {token_a}'}).json()['total'] == 0
        assert client.get('/api/customers', headers={'Authorization': f'Bearer {token_a}'}).json()['total'] == 0
        assert client.get('/api/purchases', headers={'Authorization': f'Bearer {token_a}'}).json() == []
        assert client.get('/api/held-bills', headers={'Authorization': f'Bearer {token_a}'}).json() == []
        assert len(client.get('/api/users', headers={'Authorization': f'Bearer {token_a}'}).json()) == 2

        # Verify Shop B was completely unaffected
        assert client.get('/api/products', headers={'Authorization': f'Bearer {token_b}'}).json()['total'] == 1
        assert client.get('/api/products/categories', headers={'Authorization': f'Bearer {token_b}'}).json() == [
            'Fresh Breads'
        ]

        # Clear again with includeStaff=True removes cashier while keeping Admin active
        cleared2 = client.post(
            '/api/system/clear-data',
            json={'confirmText': 'CLEAR', 'includeStaff': True},
            headers={'Authorization': f'Bearer {token_a}'},
        )
        assert cleared2.status_code == 200
        assert cleared2.json()['clearedStaff'] == 1
        assert len(client.get('/api/users', headers={'Authorization': f'Bearer {token_a}'}).json()) == 1
        assert client.get('/api/auth/me', headers={'Authorization': f'Bearer {token_a}'}).status_code == 200


def test_category_rename_type_cascade_csv_import_and_purchase_validation(monkeypatch):
    import re
    from app.core.config import settings
    from app.services import otp_service

    # 1. Verify Resend API OTP delivery + error handling + end-to-end OTP verification
    sent_requests: list[dict[str, object]] = []

    class FakeResponse:
        def __init__(self, status_code: int = 200, payload: dict | None = None, text: str = ''):
            self.status_code = status_code
            self._payload = payload or {'id': 're_msg_123'}
            self.text = text or str(self._payload)

        def json(self):
            return self._payload

    def fake_httpx_post(url: str, *, headers: dict, json: dict, timeout: float):
        sent_requests.append(
            {
                'url': url,
                'headers': headers,
                'json': json,
                'timeout': timeout,
            }
        )
        if json.get('to') == ['fail-resend@gmail.com']:
            return FakeResponse(status_code=403, payload={'message': 'Invalid API key'})
        return FakeResponse(status_code=200, payload={'id': 're_msg_123'})

    monkeypatch.setattr(otp_service.httpx, 'post', fake_httpx_post)
    monkeypatch.setattr(settings, 'RESEND_API_KEY', 're_test_key_123')
    monkeypatch.setattr(settings, 'RESEND_FROM_EMAIL', 'VyaparBill <onboarding@resend.dev>')

    with TestClient(app) as client:
        email = f'imp-{uuid.uuid4().hex[:6]}@gmail.com'
        otp_req = client.post(
            '/api/auth/otp/request', json={'identifier': email, 'purpose': 'signup'}
        )
        assert otp_req.status_code == 200
        assert otp_req.json()['channel'] == 'email'
        assert otp_req.json()['devPreviewCode'] is None
        assert len(sent_requests) == 1
        req_data = sent_requests[0]
        assert req_data['url'] == settings.RESEND_API_URL
        assert req_data['headers']['Authorization'] == 'Bearer re_test_key_123'
        payload = req_data['json']
        assert payload['from'] == 'VyaparBill <onboarding@resend.dev>'
        assert payload['to'] == [email]
        assert 'VyaparBill Verification Code:' in payload['subject']

        match = re.search(r'\b(\d{6})\b', str(payload['text']))
        assert match is not None
        otp = match.group(1)

        # Verify Resend API 4xx propagates cleanly as 502 Bad Gateway
        fail_req = client.post(
            '/api/auth/otp/request', json={'identifier': 'fail-resend@gmail.com', 'purpose': 'signup'}
        )
        assert fail_req.status_code == 502
        assert 'Resend API error (403)' in fail_req.json()['detail']

        # Reset Resend settings so remaining tests aren't affected
        monkeypatch.setattr(settings, 'RESEND_API_KEY', '')

        token = client.post(
            '/api/auth/signup',
            json={
                'ownerName': 'Import Owner',
                'shopName': 'Import Mart',
                'identifier': email,
                'password': 'password123',
                'shopCategory': 'General Retail',
                'otpCode': otp,
            },
        ).json()['accessToken']

        # 2. CSV/Excel import: create mode + HSN + blank costPrice + invalid row handling
        imp_res = client.post(
            '/api/products/import',
            json={
                'mode': 'create',
                'products': [
                    {
                        'name': 'Masala Oats',
                        'barcode': '8901112223334',
                        'hsnCode': '1904',
                        'category': 'Breakfast',
                        'productType': 'grocery',
                        'unit': 'pack',
                        'sellingPrice': '₹45.00',
                        'costPrice': '',
                        'taxPercent': '5%',
                        'stockQty': 20,
                        'minStockAlert': 4,
                    },
                    {
                        'name': 'Broken Price Item',
                        'sellingPrice': 'not-a-number',
                        'stockQty': 5,
                    },
                ],
            },
            headers={'Authorization': f'Bearer {token}'},
        )
        assert imp_res.status_code == 200
        imp_body = imp_res.json()
        assert imp_body['imported'] == 1
        assert imp_body['skipped'] == 1
        assert len(imp_body['errors']) == 1

        prods = client.get('/api/products', headers={'Authorization': f'Bearer {token}'}).json()['items']
        assert len(prods) == 1
        assert prods[0]['hsnCode'] == '1904'
        assert prods[0]['costPrice'] is None
        assert prods[0]['stockQty'] == 20

        # 3. Upsert mode increments stock & updates cost/price on matching barcode
        imp_upsert = client.post(
            '/api/products/import',
            json={
                'mode': 'upsert',
                'products': [
                    {
                        'name': 'Masala Oats',
                        'barcode': '8901112223334',
                        'category': 'Breakfast',
                        'sellingPrice': '48.00',
                        'costPrice': '32.00',
                        'stockQty': 10,
                    }
                ],
            },
            headers={'Authorization': f'Bearer {token}'},
        )
        assert imp_upsert.status_code == 200
        assert imp_upsert.json()['updated'] == 1
        assert imp_upsert.json()['imported'] == 0

        prod_after_upsert = client.get(
            '/api/products', headers={'Authorization': f'Bearer {token}'}
        ).json()['items'][0]
        assert prod_after_upsert['stockQty'] == 30
        assert prod_after_upsert['sellingPrice'] == '48.00'
        assert prod_after_upsert['costPrice'] == '32.00'

        # 4. Rename category & update productType cascading to products
        rename_res = client.put(
            '/api/products/categories',
            json={
                'oldName': 'Breakfast',
                'newName': 'Morning Foods',
                'productType': 'general_retail',
            },
            headers={'Authorization': f'Bearer {token}'},
        )
        assert rename_res.status_code == 200
        assert rename_res.json()['newName'] == 'Morning Foods'
        assert rename_res.json()['updatedProducts'] == 1
        assert rename_res.json()['categories'] == ['Morning Foods']

        prod_after_rename = client.get(
            '/api/products', headers={'Authorization': f'Bearer {token}'}
        ).json()['items'][0]
        assert prod_after_rename['category'] == 'Morning Foods'
        assert prod_after_rename['productType'] == 'general_retail'

        # 5. Purchase with sellingPrice update and invalid costPrice validation
        bad_pur = client.post(
            '/api/purchases',
            json={
                'supplierName': 'Test Dist',
                'invoiceRef': 'INV-BAD',
                'items': [
                    {
                        'productId': prod_after_rename['id'],
                        'productName': 'Masala Oats',
                        'quantity': 5,
                        'costPrice': '-10',
                    }
                ],
            },
            headers={'Authorization': f'Bearer {token}'},
        )
        assert bad_pur.status_code == 400

        good_pur = client.post(
            '/api/purchases',
            json={
                'supplierName': 'Test Dist',
                'invoiceRef': 'INV-OK',
                'items': [
                    {
                        'productId': prod_after_rename['id'],
                        'productName': 'Masala Oats',
                        'quantity': 5,
                        'costPrice': '34.00',
                        'sellingPrice': '50.00',
                    }
                ],
            },
            headers={'Authorization': f'Bearer {token}'},
        )
        assert good_pur.status_code == 200
        prod_after_pur = client.get(
            '/api/products', headers={'Authorization': f'Bearer {token}'}
        ).json()['items'][0]
        assert prod_after_pur['stockQty'] == 35
        assert prod_after_pur['sellingPrice'] == '50.00'


