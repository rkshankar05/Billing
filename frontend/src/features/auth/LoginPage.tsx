import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { ArrowLeft, Eye, EyeOff, KeyRound, MailCheck, Receipt, ShieldCheck, UserCheck } from 'lucide-react';
import { ShopTypeSelector } from '@/components/ShopTypeSelector';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { useTranslation } from '@/i18n';
import { USE_MOCKS } from '@/lib/api/client';
import type { OtpRequestResult, ShopCategory } from '@/lib/types/domain';
import { useAuth } from './AuthContext';

const loginSchema = z.object({
  identifier: z.string().min(1, 'Mobile number, Gmail, or username is required'),
  password: z.string().min(1, 'Password is required'),
});

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

function isValidMobileOrEmail(val: string): boolean {
  const cleaned = val.trim();
  if (EMAIL_RE.test(cleaned)) return true;
  const digits = cleaned.replace(/[\s\-()+]/g, '').replace(/^91(?=\d{10}$)/, '');
  return /^\d{10,15}$/.test(digits);
}

const signupSchema = z.object({
  ownerName: z.string().min(2, 'Your name is required'),
  shopName: z.string().min(2, 'Shop name is required'),
  identifier: z
    .string()
    .refine(isValidMobileOrEmail, 'Enter a valid 10-digit mobile number or Gmail/email address'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
  shopCategory: z.string().min(1, 'Shop type is required'),
});

type LoginFormValues = z.infer<typeof loginSchema>;
type SignupFormValues = z.infer<typeof signupSchema>;

export function LoginPage() {
  const { t } = useTranslation();
  const { login, loginWithOtp, requestOtp, resetPasswordWithOtp, signup } = useAuth();
  const [mode, setMode] = useState<'login' | 'signup' | 'forgot'>('login');
  const [loginMethod, setLoginMethod] = useState<'password' | 'otp'>('password');
  const [loginOtpSent, setLoginOtpSent] = useState(false);
  const [loginOtpCode, setLoginOtpCode] = useState('');
  const [signupStep, setSignupStep] = useState<'details' | 'otp'>('details');
  const [signupOtpCode, setSignupOtpCode] = useState('');
  const [signupValues, setSignupValues] = useState<SignupFormValues | null>(null);
  const [forgotIdentifier, setForgotIdentifier] = useState('');
  const [forgotStep, setForgotStep] = useState<'request' | 'verify'>('request');
  const [forgotOtpCode, setForgotOtpCode] = useState('');
  const [forgotNewPassword, setForgotNewPassword] = useState('');
  const [otpInfo, setOtpInfo] = useState<OtpRequestResult | null>(null);
  const [otpBusy, setOtpBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [showPass, setShowPass] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loginForm = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { identifier: '', password: '' },
  });

  const signupForm = useForm<SignupFormValues>({
    resolver: zodResolver(signupSchema),
    defaultValues: {
      ownerName: '',
      shopName: '',
      identifier: '',
      password: '',
      shopCategory: 'General Retail',
    },
  });

  const resetAuthHelpers = () => {
    setError(null);
    setNotice(null);
    setOtpInfo(null);
  };

  const onLoginSubmit = async (values: LoginFormValues) => {
    resetAuthHelpers();
    try {
      await login(values.identifier, values.password);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('auth.invalidCredentials'));
    }
  };

  const handleRequestLoginOtp = async () => {
    resetAuthHelpers();
    const ident = loginForm.getValues('identifier').trim();
    if (!ident) {
      setError('Enter your registered mobile number or email first');
      return;
    }
    setOtpBusy(true);
    try {
      const res = await requestOtp(ident, 'login');
      setOtpInfo(res);
      setLoginOtpSent(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send OTP');
    } finally {
      setOtpBusy(false);
    }
  };

  const handleVerifyLoginOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    resetAuthHelpers();
    const ident = loginForm.getValues('identifier').trim();
    if (loginOtpCode.trim().length !== 6) {
      setError('Enter the 6-digit OTP code');
      return;
    }
    setOtpBusy(true);
    try {
      await loginWithOtp(ident, loginOtpCode.trim());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid OTP');
    } finally {
      setOtpBusy(false);
    }
  };

  const onSignupSubmit = async (values: SignupFormValues) => {
    resetAuthHelpers();
    setOtpBusy(true);
    try {
      const res = await requestOtp(values.identifier, 'signup');
      setSignupValues(values);
      setOtpInfo(res);
      setSignupOtpCode('');
      setSignupStep('otp');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send verification OTP');
    } finally {
      setOtpBusy(false);
    }
  };

  const handleCompleteSignupWithOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!signupValues) return;
    resetAuthHelpers();
    if (signupOtpCode.trim().length !== 6) {
      setError('Enter the 6-digit verification OTP');
      return;
    }
    setOtpBusy(true);
    try {
      await signup({
        ownerName: signupValues.ownerName,
        shopName: signupValues.shopName,
        identifier: signupValues.identifier,
        password: signupValues.password,
        shopCategory: signupValues.shopCategory as ShopCategory,
        otpCode: signupOtpCode.trim(),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'OTP verification failed');
    } finally {
      setOtpBusy(false);
    }
  };

  const handleRequestForgotOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    resetAuthHelpers();
    if (!forgotIdentifier.trim()) {
      setError('Enter your registered mobile number or email');
      return;
    }
    setOtpBusy(true);
    try {
      const res = await requestOtp(forgotIdentifier.trim(), 'reset_password');
      setOtpInfo(res);
      setForgotStep('verify');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send reset OTP');
    } finally {
      setOtpBusy(false);
    }
  };

  const handleConfirmForgotReset = async (e: React.FormEvent) => {
    e.preventDefault();
    resetAuthHelpers();
    if (forgotOtpCode.trim().length !== 6) {
      setError('Enter the 6-digit OTP');
      return;
    }
    if (forgotNewPassword.length < 6) {
      setError('New password must be at least 6 characters');
      return;
    }
    setOtpBusy(true);
    try {
      await resetPasswordWithOtp(forgotIdentifier.trim(), forgotOtpCode.trim(), forgotNewPassword);
      setMode('login');
      setLoginMethod('password');
      setForgotStep('request');
      setNotice('Password updated! You can now sign in with your new password.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Password reset failed');
    } finally {
      setOtpBusy(false);
    }
  };

  const quickLogin = async (username: string) => {
    loginForm.setValue('identifier', username);
    loginForm.setValue('password', 'password');
    setError(null);
    try {
      await login(username, 'password');
    } catch (err) {
      setError(err instanceof Error ? err.message : t('auth.invalidCredentials'));
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-background p-4">
      <div className="w-full max-w-md space-y-6">
        <div className="flex flex-col items-center text-center space-y-2">
          <div className="h-12 w-12 rounded-xl bg-primary text-primary-foreground flex items-center justify-center shadow-md">
            <Receipt className="h-6 w-6" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight">{t('app.name')}</h1>
          <p className="text-sm text-muted-foreground">{t('app.tagline')}</p>
        </div>

        <Card>
          <div className="grid grid-cols-2 border-b border-border p-1 bg-muted/40 rounded-t-xl">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setSignupStep('details');
                resetAuthHelpers();
              }}
              className={`py-2 text-sm font-semibold rounded-lg cursor-pointer transition-colors ${
                mode === 'login' || mode === 'forgot'
                  ? 'bg-card text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {t('auth.signInTab')}
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('signup');
                setSignupStep('details');
                resetAuthHelpers();
              }}
              className={`py-2 text-sm font-semibold rounded-lg cursor-pointer transition-colors ${
                mode === 'signup'
                  ? 'bg-card text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {t('auth.signUpTab')}
            </button>
          </div>

          <CardHeader>
            <CardTitle>
              {mode === 'login'
                ? t('auth.title')
                : mode === 'forgot'
                  ? 'Reset Password via OTP'
                  : signupStep === 'otp'
                    ? 'Verify 6-Digit OTP'
                    : t('auth.signupTitle')}
            </CardTitle>
            <p className="text-sm text-muted-foreground">
              {mode === 'login'
                ? t('auth.subtitle')
                : mode === 'forgot'
                  ? 'Verify your mobile or Gmail to set a new password'
                  : signupStep === 'otp'
                    ? 'Enter the 6-digit verification code to create your shop'
                    : t('auth.signupSubtitle')}
            </p>
          </CardHeader>

          <CardContent>
            {notice && (
              <div className="mb-4 rounded-lg bg-emerald-500/10 border border-emerald-500/30 px-3 py-2 text-sm text-emerald-700 dark:text-emerald-300">
                {notice}
              </div>
            )}
            {otpInfo && (
              <div className="mb-4 rounded-lg bg-primary/10 border border-primary/30 px-3 py-2.5 text-xs space-y-1">
                <div className="flex items-center gap-1.5 font-semibold text-primary">
                  <MailCheck className="h-4 w-4" />
                  OTP sent to {otpInfo.maskedTarget} ({otpInfo.channel}). Check your inbox.
                </div>
                {USE_MOCKS && otpInfo.devPreviewCode && (
                  <p className="text-foreground">
                    Offline Mock OTP:{' '}
                    <code className="font-mono font-bold text-sm px-1.5 py-0.5 rounded bg-background border border-border">
                      {otpInfo.devPreviewCode}
                    </code>
                  </p>
                )}
              </div>
            )}
            {error && (
              <div className="mb-4 rounded-lg bg-destructive/10 border border-destructive/30 px-3 py-2 text-sm text-destructive">
                {error}
              </div>
            )}

            {mode === 'login' && loginMethod === 'password' && (
              <form onSubmit={loginForm.handleSubmit(onLoginSubmit)} className="space-y-4">
                <div className="space-y-1.5">
                  <label className="text-sm font-medium" htmlFor="login-identifier">
                    {t('auth.username')}
                  </label>
                  <Input
                    id="login-identifier"
                    autoFocus
                    autoComplete="username"
                    placeholder="9876543210, you@gmail.com, or admin"
                    {...loginForm.register('identifier')}
                  />
                  {loginForm.formState.errors.identifier && (
                    <p className="text-xs text-destructive">
                      {loginForm.formState.errors.identifier.message}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="text-sm font-medium" htmlFor="login-password">
                      {t('auth.password')}
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setMode('forgot');
                        setForgotStep('request');
                        resetAuthHelpers();
                      }}
                      className="text-xs text-primary hover:underline cursor-pointer"
                    >
                      Forgot Password?
                    </button>
                  </div>
                  <div className="relative">
                    <Input
                      id="login-password"
                      type={showPass ? 'text' : 'password'}
                      autoComplete="current-password"
                      placeholder="••••••••"
                      className="pr-10"
                      {...loginForm.register('password')}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPass((v) => !v)}
                      className="absolute right-2.5 top-2.5 text-muted-foreground hover:text-foreground cursor-pointer"
                      aria-label={showPass ? 'Hide password' : 'Show password'}
                    >
                      {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                  {loginForm.formState.errors.password && (
                    <p className="text-xs text-destructive">
                      {loginForm.formState.errors.password.message}
                    </p>
                  )}
                </div>

                <Button
                  type="submit"
                  className="w-full"
                  size="lg"
                  disabled={loginForm.formState.isSubmitting}
                >
                  {loginForm.formState.isSubmitting ? t('auth.signingIn') : t('auth.signIn')}
                </Button>

                <div className="text-center">
                  <button
                    type="button"
                    onClick={() => {
                      setLoginMethod('otp');
                      setLoginOtpSent(false);
                      resetAuthHelpers();
                    }}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:underline cursor-pointer"
                  >
                    <KeyRound className="h-3.5 w-3.5" /> Login with 6-Digit OTP instead
                  </button>
                </div>
              </form>
            )}

            {mode === 'login' && loginMethod === 'otp' && (
              <form onSubmit={handleVerifyLoginOtp} className="space-y-4">
                <div className="space-y-1.5">
                  <label className="text-sm font-medium" htmlFor="login-otp-identifier">
                    Registered Mobile / Gmail
                  </label>
                  <Input
                    id="login-otp-identifier"
                    placeholder="9876543210 or you@gmail.com"
                    {...loginForm.register('identifier')}
                  />
                </div>

                {!loginOtpSent ? (
                  <Button
                    type="button"
                    className="w-full"
                    size="lg"
                    onClick={handleRequestLoginOtp}
                    disabled={otpBusy}
                  >
                    {otpBusy ? 'Sending OTP…' : 'Send 6-Digit OTP'}
                  </Button>
                ) : (
                  <>
                    <div className="space-y-1.5">
                      <label className="text-sm font-medium" htmlFor="login-otp-code">
                        6-Digit OTP
                      </label>
                      <Input
                        id="login-otp-code"
                        value={loginOtpCode}
                        onChange={(e) => setLoginOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        placeholder="Enter 6-digit code"
                        maxLength={6}
                        className="font-mono tracking-widest text-center text-lg"
                      />
                    </div>
                    <Button type="submit" className="w-full" size="lg" disabled={otpBusy}>
                      {otpBusy ? 'Verifying…' : 'Verify & Sign In'}
                    </Button>
                  </>
                )}

                <div className="text-center">
                  <button
                    type="button"
                    onClick={() => {
                      setLoginMethod('password');
                      resetAuthHelpers();
                    }}
                    className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" /> Use Password Login
                  </button>
                </div>
              </form>
            )}

            {mode === 'forgot' && (
              <form
                onSubmit={forgotStep === 'request' ? handleRequestForgotOtp : handleConfirmForgotReset}
                className="space-y-4"
              >
                <div className="space-y-1.5">
                  <label className="text-sm font-medium" htmlFor="forgot-ident">
                    Registered Mobile / Gmail
                  </label>
                  <Input
                    id="forgot-ident"
                    value={forgotIdentifier}
                    onChange={(e) => setForgotIdentifier(e.target.value)}
                    disabled={forgotStep === 'verify'}
                    placeholder="9876543210 or you@gmail.com"
                  />
                </div>
                {forgotStep === 'verify' && (
                  <>
                    <div className="space-y-1.5">
                      <label className="text-sm font-medium" htmlFor="forgot-otp">
                        6-Digit OTP
                      </label>
                      <Input
                        id="forgot-otp"
                        value={forgotOtpCode}
                        onChange={(e) => setForgotOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        placeholder="123456"
                        maxLength={6}
                        className="font-mono tracking-widest text-center text-lg"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-sm font-medium" htmlFor="forgot-pass">
                        New Password (min 6 chars)
                      </label>
                      <Input
                        id="forgot-pass"
                        type="password"
                        value={forgotNewPassword}
                        onChange={(e) => setForgotNewPassword(e.target.value)}
                        placeholder="••••••••"
                      />
                    </div>
                  </>
                )}
                <Button type="submit" className="w-full" size="lg" disabled={otpBusy}>
                  {otpBusy
                    ? 'Please wait…'
                    : forgotStep === 'request'
                      ? 'Send Reset OTP'
                      : 'Reset Password'}
                </Button>
                <div className="text-center">
                  <button
                    type="button"
                    onClick={() => {
                      setMode('login');
                      resetAuthHelpers();
                    }}
                    className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" /> Back to Sign In
                  </button>
                </div>
              </form>
            )}

            {mode === 'signup' && signupStep === 'otp' && (
              <form onSubmit={handleCompleteSignupWithOtp} className="space-y-4">
                <div className="space-y-1.5">
                  <label className="text-sm font-medium" htmlFor="signup-otp-code">
                    6-Digit Verification OTP
                  </label>
                  <Input
                    id="signup-otp-code"
                    autoFocus
                    value={signupOtpCode}
                    onChange={(e) => setSignupOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="Enter 6-digit OTP"
                    maxLength={6}
                    className="font-mono tracking-widest text-center text-lg"
                  />
                </div>
                <Button type="submit" className="w-full" size="lg" disabled={otpBusy}>
                  {otpBusy ? t('auth.creatingAccount') : 'Verify OTP & Create Shop'}
                </Button>
                <div className="flex items-center justify-between text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      setSignupStep('details');
                      resetAuthHelpers();
                    }}
                    className="text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    ← Edit Details
                  </button>
                  <button
                    type="button"
                    disabled={otpBusy}
                    onClick={() => signupValues && onSignupSubmit(signupValues)}
                    className="text-primary hover:underline cursor-pointer"
                  >
                    Resend OTP
                  </button>
                </div>
              </form>
            )}

            {mode === 'signup' && signupStep === 'details' && (
              <form onSubmit={signupForm.handleSubmit(onSignupSubmit)} className="space-y-3.5">
                <div className="grid sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-sm font-medium" htmlFor="signup-owner">
                      {t('auth.ownerName')}
                    </label>
                    <Input
                      id="signup-owner"
                      autoFocus
                      placeholder="Ramesh Gupta"
                      {...signupForm.register('ownerName')}
                    />
                    {signupForm.formState.errors.ownerName && (
                      <p className="text-xs text-destructive">
                        {signupForm.formState.errors.ownerName.message}
                      </p>
                    )}
                  </div>
                  <div className="space-y-1">
                    <label className="text-sm font-medium" htmlFor="signup-shop">
                      {t('auth.shopName')}
                    </label>
                    <Input
                      id="signup-shop"
                      placeholder="Gupta Medical & Mart"
                      {...signupForm.register('shopName')}
                    />
                    {signupForm.formState.errors.shopName && (
                      <p className="text-xs text-destructive">
                        {signupForm.formState.errors.shopName.message}
                      </p>
                    )}
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-sm font-medium" htmlFor="signup-identifier">
                    {t('auth.mobileOrGmail')}
                  </label>
                  <Input
                    id="signup-identifier"
                    placeholder="9876543210 or shop@gmail.com"
                    {...signupForm.register('identifier')}
                  />
                  {signupForm.formState.errors.identifier && (
                    <p className="text-xs text-destructive">
                      {signupForm.formState.errors.identifier.message}
                    </p>
                  )}
                </div>

                <div className="grid sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-sm font-medium" htmlFor="signup-password">
                      {t('auth.password')}
                    </label>
                    <div className="relative">
                      <Input
                        id="signup-password"
                        type={showPass ? 'text' : 'password'}
                        placeholder="Min 6 chars"
                        className="pr-10"
                        {...signupForm.register('password')}
                      />
                      <button
                        type="button"
                        onClick={() => setShowPass((v) => !v)}
                        className="absolute right-2.5 top-2.5 text-muted-foreground hover:text-foreground cursor-pointer"
                        aria-label={showPass ? 'Hide password' : 'Show password'}
                      >
                        {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                    {signupForm.formState.errors.password && (
                      <p className="text-xs text-destructive">
                        {signupForm.formState.errors.password.message}
                      </p>
                    )}
                  </div>

                  <div className="space-y-1">
                    <label className="text-sm font-medium" htmlFor="signup-cat">
                      {t('auth.shopCategory')}
                    </label>
                    <ShopTypeSelector
                      id="signup-cat"
                      value={signupForm.watch('shopCategory')}
                      onChange={(val) => signupForm.setValue('shopCategory', val)}
                    />
                  </div>
                </div>

                <Button
                  type="submit"
                  className="w-full"
                  size="lg"
                  disabled={signupForm.formState.isSubmitting || otpBusy}
                >
                  {otpBusy ? 'Sending OTP…' : 'Continue & Verify OTP'}
                </Button>
              </form>
            )}

            {USE_MOCKS && mode === 'login' && (
              <div className="mt-5 pt-4 border-t border-border space-y-2">
                <p className="text-xs font-medium text-muted-foreground text-center">
                  Quick Demo Sign-In (Password: <code className="text-foreground">password</code>)
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => quickLogin('admin')}
                    disabled={loginForm.formState.isSubmitting}
                  >
                    <ShieldCheck className="h-4 w-4 text-primary" />
                    {t('auth.demoAdmin')}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => quickLogin('cashier')}
                    disabled={loginForm.formState.isSubmitting}
                  >
                    <UserCheck className="h-4 w-4 text-emerald-600" />
                    {t('auth.demoCashier')}
                  </Button>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
