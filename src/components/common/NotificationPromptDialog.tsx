import { useEffect, useState } from 'react';
import { Bell, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { useI18n } from '@/app/I18nProvider';
import { useUnreadSubmissionsCount } from '@/components/project/ProjectInteractions';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useAuth } from '@/hooks/useAuth';
import {
  dismissPushPrompt,
  enablePushNotifications,
  getNotificationPermission,
  hasDismissedPushPrompt,
  isPushSupported,
  syncAppBadge,
  syncCurrentPushSubscription,
} from '@/services/pushNotifications';

// First-time notification permission prompt (triggers native system permission
// inside an explicit user click so iOS PWA / Safari / Chrome all honor it) plus
// automatic App Icon Badge synchronization for unread inbox items.
export function NotificationPromptDialog() {
  const { t } = useI18n();
  const { user, status } = useAuth();
  const { unreadCount } = useUnreadSubmissionsCount();
  const [open, setOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Sync unread count to the PWA / Dock app badge whenever it changes.
  useEffect(() => {
    if (status !== 'authenticated') {
      syncAppBadge(0);
      return;
    }
    syncAppBadge(unreadCount);
  }, [status, unreadCount]);

  // Keep push subscription synced silently if already granted, or show the
  // clean first-time prompt once when permission is still 'default'.
  useEffect(() => {
    if (status !== 'authenticated' || !user?.$id) return;
    if (!isPushSupported()) return;

    const permission = getNotificationPermission();
    if (permission === 'granted') {
      void syncCurrentPushSubscription(user);
      return;
    }
    if (permission !== 'default' || hasDismissedPushPrompt(user.$id)) return;

    const timer = window.setTimeout(() => {
      if (getNotificationPermission() === 'default' && !hasDismissedPushPrompt(user.$id)) {
        setOpen(true);
      }
    }, 900);

    return () => window.clearTimeout(timer);
  }, [status, user]);

  if (!user) return null;

  const handleDismiss = () => {
    dismissPushPrompt(user.$id);
    setOpen(false);
  };

  const handleEnable = async () => {
    if (submitting) return;
    setSubmitting(true);
    try {
      const result = await enablePushNotifications(user, { sendWelcomeTest: true });
      if (result.ok) {
        setOpen(false);
        toast.success(t('已开启收件箱消息通知'));
        return;
      }
      if (result.reason === 'denied') {
        dismissPushPrompt(user.$id);
        setOpen(false);
        toast.error(t('浏览器或系统已禁止通知权限，可在设置中重新开启'));
        return;
      }
      if (result.reason === 'default') {
        handleDismiss();
        return;
      }
      toast.error(t('消息通知开启失败，请稍后在「我的」中重试'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) handleDismiss();
      }}
    >
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <div className="mb-2 inline-flex h-10 w-10 items-center justify-center rounded-full bg-muted text-foreground">
            <Bell className="h-5 w-5" />
          </div>
          <DialogTitle>{t('开启收件箱消息通知')}</DialogTitle>
          <DialogDescription>
            {t('收到新的项目投递时，会在桌面直接弹出提醒并更新图标未读角标。随时可在「我的 → 资料」中关闭。')}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="mt-2 gap-2 sm:gap-2">
          <Button
            type="button"
            variant="ghost"
            className="rounded-full"
            disabled={submitting}
            onClick={handleDismiss}
          >
            {t('暂不开启')}
          </Button>
          <Button
            type="button"
            className="rounded-full"
            disabled={submitting}
            onClick={() => void handleEnable()}
          >
            {submitting ? (
              <>
                <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                {t('开启中…')}
              </>
            ) : (
              t('立即开启')
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
