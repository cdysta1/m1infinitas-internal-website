import { useI18n } from '@/app/I18nProvider';
import { useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useAuth } from '@/hooks/useAuth';
import { buildAuthPath, readRedirectTarget } from '@/lib/redirect';
import { InviteCodeError } from '@/services/auth';
import { LanguageSwitcher } from '@/components/common/LanguageSwitcher';
import { M1LogoMark } from '@/components/common/M1LogoMark';

export function RegisterPage() {
  const { t, errorText } = useI18n();
  const { register } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const from = readRedirectTarget(searchParams, location.state);
  const [form, setForm] = useState({
    inviteCode: '',
    email: '',
    password: '',
    name: '',
    wechat: '',
  });
  const [pending, setPending] = useState(false);

  const setField = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => {
    setForm((f) => ({ ...f, [k]: e.target.value }));
  };

  const canSubmit =
    form.inviteCode.trim().length > 0 &&
    form.email.trim().length > 0 &&
    form.password.length >= 8 &&
    form.name.trim().length > 0 &&
    form.wechat.trim().length > 0 &&
    !pending;

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    setPending(true);
    try {
      await register({
        inviteCode: form.inviteCode.trim(),
        email: form.email.trim(),
        password: form.password,
        name: form.name.trim(),
        wechat: form.wechat.trim(),
      });
      toast.success(t('注册成功，欢迎来到 M1'));
      navigate(from, { replace: true });
    } catch (err) {
      console.error('[register] failed', err);
      if (err instanceof InviteCodeError) {
        toast.error(t('邀请码不正确，请向管理员索取'));
      } else {
        toast.error(errorText(err, '注册失败'));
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
          <h1 className="mt-2 text-xl font-semibold tracking-tight">{t('注册')}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{t('仅限内部成员，需邀请码')}</p>
        </div>

        <form onSubmit={onSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="invite">{t('邀请码')}</Label>
            <Input
              id="invite"
              value={form.inviteCode}
              onChange={setField('inviteCode')}
              placeholder={t('向管理员索取')}
              autoComplete="off"
              disabled={pending}
              required
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="email">{t('邮箱')}</Label>
            <Input
              id="email"
              type="email"
              inputMode="email"
              autoComplete="email"
              value={form.email}
              onChange={setField('email')}
              placeholder="you@studio.com"
              disabled={pending}
              required
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="password">{t('密码')}</Label>
            <Input
              id="password"
              type="password"
              autoComplete="new-password"
              value={form.password}
              onChange={setField('password')}
              placeholder={t('至少 8 位')}
              minLength={8}
              disabled={pending}
              required
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="name">{t('昵称')}</Label>
              <Input
                id="name"
                value={form.name}
                onChange={setField('name')}
                placeholder={t('你的昵称')}
                maxLength={64}
                disabled={pending}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="wechat">{t('微信号')}</Label>
              <Input
                id="wechat"
                value={form.wechat}
                onChange={setField('wechat')}
                placeholder={t('用于内部联系')}
                maxLength={64}
                disabled={pending}
                required
              />
            </div>
          </div>

          <Button
            type="submit"
            size="lg"
            className="w-full rounded-full"
            disabled={!canSubmit}
          >
            {pending ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />{t('注册中…')}</>
            ) : (
              t('注册并进入')
            )}
          </Button>
        </form>

        <p className="mt-6 text-center text-xs text-muted-foreground">{t('已有账号？')}{' '}
          <Link to={buildAuthPath('/login', from)} className="text-foreground underline underline-offset-4">{t('直接登录')}</Link>
        </p>
      </div>
    </div>
  );
}
