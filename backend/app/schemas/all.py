from typing import Any, Literal
from pydantic import BaseModel, Field


class AuthUserOut(BaseModel):
    id: str
    shopId: str
    name: str
    username: str
    email: str | None = None
    mobile: str | None = None
    role: str
    canEditPrice: bool


class LoginIn(BaseModel):
    username: str | None = None
    identifier: str | None = None
    password: str


class SignupIn(BaseModel):
    ownerName: str = Field(min_length=2)
    shopName: str = Field(min_length=2)
    identifier: str = Field(min_length=5)
    password: str = Field(min_length=6)
    shopCategory: str = 'general_retail'
    otpCode: str | None = None


class OtpRequestIn(BaseModel):
    identifier: str = Field(min_length=3)
    purpose: str = 'signup'


class OtpRequestOut(BaseModel):
    sent: bool
    channel: str
    maskedTarget: str
    expiresInSeconds: int
    devPreviewCode: str | None = None


class OtpLoginIn(BaseModel):
    identifier: str = Field(min_length=3)
    otpCode: str = Field(min_length=6, max_length=6)


class PasswordResetIn(BaseModel):
    identifier: str = Field(min_length=3)
    otpCode: str = Field(min_length=6, max_length=6)
    newPassword: str = Field(min_length=6)


class StaffCreateIn(BaseModel):
    name: str = Field(min_length=2)
    identifier: str = Field(min_length=3)
    password: str = Field(min_length=6)
    canEditPrice: bool = False


class AuthResponseOut(BaseModel):
    accessToken: str
    user: AuthUserOut


class UserPatchIn(BaseModel):
    canEditPrice: bool


class IntegrationStatusOut(BaseModel):
    databaseEngine: str
    supabaseDbConfigured: bool
    cloudinaryConfigured: bool


class MediaUploadOut(BaseModel):
    url: str
    publicId: str | None = None
    storage: str
    bytes: int


class ShopSummaryOut(BaseModel):
    id: str
    name: str
    shopCategory: str
    isActive: bool


class CreateShopIn(BaseModel):
    shopName: str = Field(min_length=2)
    shopCategory: str = 'General Retail'
    copyFromCurrentShop: bool = True


class SwitchShopIn(BaseModel):
    shopId: str


class CleanupHistoryIn(BaseModel):
    retentionDays: int | None = Field(default=None, ge=1, le=3650)


class CleanupHistoryOut(BaseModel):
    clearedBills: int
    clearedLedgerEntries: int
    skippedDueCustomers: int


class ShopSettingsOut(BaseModel):
    shopName: str
    shopCategory: str
    phone: str
    address: str
    gstin: str
    currencySymbol: str
    taxInclusive: bool
    defaultPaperSize: str
    cashierMaxDiscountPct: int
    invoiceFooter: str
    setupCompleted: bool
    customCategories: list[str] = []
    autoClearHistoryDays: int | None = None
    lastCleanupAt: str | None = None
    upiId: str = ''
    invoicePrefix: str = 'INV-'
    showGstBreakdown: bool = True
    showAmountInWords: bool = True
    showHsnOnInvoice: bool = True
    defaultGstPercent: str = '0'
    logoUrl: str | None = None
    logoPublicId: str | None = None
    tagline: str = 'Quality products. Better service.'
    brandColor: str = '#171717'
    invoiceTemplate: str = 'modern'
    showLogoOnInvoice: bool = True
    showCustomerOnInvoice: bool = True


class ShopSettingsUpdateIn(BaseModel):
    shopName: str | None = None
    shopCategory: str | None = None
    phone: str | None = None
    address: str | None = None
    gstin: str | None = None
    currencySymbol: str | None = None
    taxInclusive: bool | None = None
    defaultPaperSize: str | None = None
    cashierMaxDiscountPct: int | None = None
    invoiceFooter: str | None = None
    setupCompleted: bool | None = None
    customCategories: list[str] | None = None
    autoClearHistoryDays: int | None = None
    upiId: str | None = None
    invoicePrefix: str | None = None
    showGstBreakdown: bool | None = None
    showAmountInWords: bool | None = None
    showHsnOnInvoice: bool | None = None
    defaultGstPercent: str | None = None
    logoUrl: str | None = None
    logoPublicId: str | None = None
    tagline: str | None = None
    brandColor: str | None = None
    invoiceTemplate: str | None = None
    showLogoOnInvoice: bool | None = None
    showCustomerOnInvoice: bool | None = None


class DimensionsCm(BaseModel):
    width: int = 10
    height: int = 15
    depth: int = 6


class ProductBatchOut(BaseModel):
    id: str
    batchNo: str
    expiryDate: str
    quantity: int
    costPrice: str | None = None


class ProductBatchIn(BaseModel):
    id: str | None = None
    batchNo: str
    expiryDate: str
    quantity: int
    costPrice: str | None = None


class ProductOut(BaseModel):
    id: str
    name: str
    barcode: str | None = None
    hsnCode: str | None = None
    category: str
    productType: str
    unit: str
    sellingPrice: str
    costPrice: str | None = None
    taxPercent: str
    stockQty: int
    minStockAlert: int
    description: str | None = None
    hasBatches: bool | None = None
    batches: list[ProductBatchOut] | None = None
    manufacturer: str | None = None
    isbn: str | None = None
    author: str | None = None
    publisher: str | None = None
    imageDataUrl: str | None = None
    imagePublicId: str | None = None
    colorHex: str | None = None
    shape3d: str | None = None
    dimensionsCm: DimensionsCm | None = None
    updatedAt: str


class CategoryIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)


class CategoryCreateOut(BaseModel):
    category: str
    categories: list[str]


class CategoryDeleteOut(BaseModel):
    deleted: str
    clearedProducts: int
    categories: list[str]


class CategoryUpdateIn(BaseModel):
    oldName: str = Field(min_length=1, max_length=80)
    newName: str = Field(min_length=1, max_length=80)
    productType: str | None = None


class CategoryUpdateOut(BaseModel):
    oldName: str
    newName: str
    updatedProducts: int
    categories: list[str]


class ClearShopDataIn(BaseModel):
    confirmText: str
    includeStaff: bool = False


class ClearShopDataOut(BaseModel):
    clearedProducts: int
    clearedBills: int
    clearedCustomers: int
    clearedPurchases: int
    clearedHeldBills: int
    clearedCategories: int
    clearedStaff: int


class ProductIn(BaseModel):
    name: str = Field(min_length=1)
    barcode: str | None = None
    hsnCode: str | None = None
    category: str = ''
    productType: str = 'general_retail'
    unit: str = 'pcs'
    sellingPrice: str
    costPrice: str | None = None
    taxPercent: str = '0'
    stockQty: int = 0
    minStockAlert: int = 5
    description: str | None = None
    hasBatches: bool | None = None
    batches: list[ProductBatchIn] | None = None
    manufacturer: str | None = None
    isbn: str | None = None
    author: str | None = None
    publisher: str | None = None
    imageDataUrl: str | None = None
    imagePublicId: str | None = None
    colorHex: str | None = None
    shape3d: str | None = None
    dimensionsCm: DimensionsCm | None = None


class ProductImportIn(BaseModel):
    products: list[ProductIn]
    mode: Literal['create', 'upsert'] = 'create'


class BillItemIn(BaseModel):
    productId: str | None = None
    name: str
    hsnCode: str | None = None
    unit: str = 'pcs'
    quantity: int = Field(ge=1)
    unitPrice: str
    costPrice: str | None = None
    taxPercent: str = '0'
    discountMode: str = 'amount'
    discountValue: str = '0'
    batchId: str | None = None
    saveToInventory: bool = False
    taxInclusive: bool | None = None


class CreateBillIn(BaseModel):
    idempotencyKey: str
    items: list[BillItemIn] = Field(min_length=1)
    billDiscountMode: str = 'amount'
    billDiscountValue: str = '0'
    customerId: str | None = None
    customerName: str = ''
    customerMobile: str = ''
    paymentMethod: str = 'cash'
    cashReceived: str = '0'
    notes: str | None = None


class BillLineItemOut(BaseModel):
    id: str
    productId: str | None = None
    name: str
    hsnCode: str | None = None
    unit: str
    quantity: int
    returnedQuantity: int
    unitPrice: str
    taxPercent: str
    discountAmount: str
    taxableAmount: str
    taxAmount: str
    lineTotal: str
    batchNo: str | None = None


class BillOut(BaseModel):
    id: str
    billNumber: str
    idempotencyKey: str
    createdAt: str
    cashierName: str
    customerId: str | None = None
    customerName: str | None = None
    customerMobile: str | None = None
    paymentMethod: str
    status: str
    taxInclusive: bool
    items: list[BillLineItemOut]
    itemsSubtotal: str
    itemDiscountTotal: str
    billDiscountAmount: str
    taxableTotal: str
    taxTotal: str
    grandTotal: str
    amountPaid: str
    changeDue: str
    balanceDue: str
    grossProfit: str | None = None
    notes: str | None = None


class ReturnItemIn(BaseModel):
    lineId: str
    quantity: int = Field(ge=0)


class ReturnBillIn(BaseModel):
    items: list[ReturnItemIn]


class HeldBillIn(BaseModel):
    id: str
    label: str
    cart: dict[str, Any]
    heldAt: str


class CustomerOut(BaseModel):
    id: str
    name: str
    mobile: str
    address: str | None = None
    totalSpent: str
    creditBalance: str
    lastVisitAt: str | None = None


class CustomerLedgerEntryOut(BaseModel):
    id: str
    customerId: str
    date: str
    type: str
    reference: str
    amount: str
    balanceAfter: str
    notes: str | None = None


class CustomerPaymentIn(BaseModel):
    amount: str
    notes: str | None = None


class StockPurchaseItemIn(BaseModel):
    productId: str
    productName: str
    quantity: int = Field(ge=1)
    costPrice: str | None = None
    sellingPrice: str | None = None
    batchNo: str | None = None
    expiryDate: str | None = None


class StockPurchaseIn(BaseModel):
    supplierName: str
    invoiceRef: str
    items: list[StockPurchaseItemIn] = Field(min_length=1)


class StockPurchaseItemOut(BaseModel):
    productId: str
    productName: str
    quantity: int
    costPrice: str | None = None
    sellingPrice: str | None = None
    batchNo: str | None = None
    expiryDate: str | None = None


class StockPurchaseOut(BaseModel):
    id: str
    supplierName: str
    invoiceRef: str
    purchasedAt: str
    items: list[StockPurchaseItemOut]
    totalCost: str | None = None
