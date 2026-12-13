import { useI18n } from '@/app/I18nProvider';
import { useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useAuth } from '@/hooks/useAuth';
import { readLastLoginEmail } from '@/lib/localCache';
import { buildAuthPath, readRedirectTarget } from '@/lib/redirect';
import { isAppwriteUnauthorized } from '@/services/auth';
import { LanguageSwitcher } from '@/components/common/LanguageSwitcher';
import { M1LogoMark } from '@/components/common/M1LogoMark';

export function LoginPage() {
  const { t, errorText } = useI18n();
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const [email, setEmail] = useState(() => readLastLoginEmail());
  const [password, setPassword] = useState('');
  const [pending, setPending] = useState(false);

  const from = readRedirectTarget(searchParams, location.state);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password) {
      toast.error(t('请填写邮箱和密码'));
      return;
    }
    setPending(true);
    try {
      await login(email.trim(), password);
      navigate(from, { replace: true });
    } catch (err) {
      console.error('[login] failed', err);
      if (isAppwriteUnauthorized(err)) {
        toast.error(t('邮箱或密码不正确'));
      } else {
        toast.error(errorText(err, '登录失败'));
      }
    } finally {
      setPending(false);
    }
  };

  return (
    <div className="relative flex min-h-[100dvh] flex-col justify-center bg-background px-6 py-12">
      <div className="absolute right-4 top-[max(1rem,env(safe-area-inset-top))]"><LanguageSwitcher /></div>
      <div className="mx-auto w-full max-w-sm">
        <div className="mb-8 text-center">
          <M1LogoMark className="mx-auto mb-3 h-9 w-9 text-foreground" />
          <div className="text-[11px] uppercase tracking-[0.2em] text-muted-foreground">
            M1 Infinitas
          </div>
          <h1 className="mt-2 text-xl font-semibold tracking-tight">{t('登录')}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{t('内部协作平台 · 邀请制')}</p>
        </div>

        <form onSubmit={onSubmit} method="post" autoComplete="on" className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="email">{t('邮箱')}</Label>
            <Input
              id="email"
              name="email"
              type="email"
              autoComplete="username"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              inputMode="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@studio.com"
              disabled={pending}
              required
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="password">{t('密码')}</Label>
            <Input
              id="password"
              name="password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              disabled={pending}
              required
            />
          </div>

          <Button
            type="submit"
            size="lg"
            className="w-full rounded-full"
            disabled={pending}
          >
            {pending ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />{t('登录中…')}</>
            ) : (
              t('登录')
            )}
          </Button>
        </form>

        <p className="mt-6 text-center text-xs text-muted-foreground">{t('还没有账号？')}{' '}
          <Link to={buildAuthPath('/register', from)} className="text-foreground underline underline-offset-4">{t('用邀请码注册')}</Link>
        </p>
        <p className="mt-2.5 text-center text-[11px] text-muted-foreground/80">
          {t('忘记密码请联系管理员协助重置')}
        </p>
      </div>
    </div>
  );
}
