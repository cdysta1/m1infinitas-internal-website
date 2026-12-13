import { useI18n } from '@/app/I18nProvider';
import { useState } from 'react';
import { Plus, X, ImageIcon } from 'lucide-react';
import { toast } from 'sonner';
import { MAX_IMAGES_PER_POST } from '@/lib/constants';
import { isImageFile, isVideoFile } from '@/lib/media';
import { cn } from '@/lib/utils';

const isDesktopWeChat =
  typeof navigator !== 'undefined' &&
  /MicroMessenger/i.test(navigator.userAgent) &&
  !/Mobile|Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

export interface PickedImage {
  file: File;
  previewUrl: string;
}

interface ImagePickerProps {
  value: PickedImage[];
  onChange: (next: PickedImage[]) => void;
  max?: number;
  disabled?: boolean;
  showFirstAsCover?: boolean;
  // Hint shown under the picker, e.g. "第 1 张为封面"
  hint?: string;
}

// Mobile-first media picker for images and videos.
export function ImagePicker({
  value,
  onChange,
  max = MAX_IMAGES_PER_POST,
  disabled,
  showFirstAsCover = true,
  hint,
}: ImagePickerProps) {
  const { t } = useI18n();
  const [isDragging, setIsDragging] = useState(false);

  const addFiles = (files: FileList | File[]) => {
    const incoming = Array.from(files).filter((f) => isImageFile(f) || isVideoFile(f));
    if (incoming.length === 0) {
      toast.error(t('请选择图片或视频'));
      return;
    }
    const room = max - value.length;
    if (room <= 0) {
      toast.error(t('最多选择 {count} 个媒体', { count: max }));
      return;
    }
    const accepted = incoming.slice(0, room);
    if (incoming.length > room) {
      toast.message(t('已截取前 {count} 个媒体', { count: room }));
    }
    const next = accepted.map<PickedImage>((file) => ({
      file,
      previewUrl: URL.createObjectURL(file),
    }));
    onChange([...value, ...next]);
  };

  const removeAt = (idx: number) => {
    const target = value[idx];
    if (target) URL.revokeObjectURL(target.previewUrl);
    onChange(value.filter((_, i) => i !== idx));
  };

  return (
    <div>
      <div
        className={cn(
          'grid grid-cols-3 gap-2 sm:grid-cols-4',
          isDragging && 'opacity-70',
        )}
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          if (disabled) return;
          addFiles(e.dataTransfer.files);
        }}
      >
        {value.map((img, idx) => {
          const isVideo = isVideoFile(img.file);
          return (
            <div
              key={img.previewUrl}
              className="group relative aspect-square overflow-hidden rounded-lg bg-muted"
            >
              {isVideo ? (
                <video
                  src={img.previewUrl}
                  className="h-full w-full object-cover"
                  muted
                  playsInline
                  preload="metadata"
                />
              ) : (
                <img
                  src={img.previewUrl}
                  alt=""
                  className="h-full w-full object-cover"
                />
              )}
              {showFirstAsCover && idx === 0 && (
                <span className="absolute left-1 top-1 rounded-full bg-black/60 px-1.5 py-0.5 text-[10px] font-medium text-white">{t('封面')}</span>
              )}
              {isVideo && (
                <span className="absolute bottom-1 left-1 rounded-full bg-black/60 px-1.5 py-0.5 text-[10px] font-medium text-white">{t('视频')}</span>
              )}
              <button
                type="button"
                onClick={() => removeAt(idx)}
                aria-label={t('移除第 {index} 个媒体', { index: idx + 1 })}
                className={cn(
                  'absolute right-1 top-1 rounded-full bg-black/60 p-1 text-white',
                  'opacity-0 transition-opacity group-hover:opacity-100',
                  // Always visible on touch devices.
                  'touch-action-manipulation [@media(hover:none)]:opacity-100',
                )}
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          );
        })}

        {value.length < max && !disabled && (
          <label
            className={cn(
              'relative flex aspect-square cursor-pointer items-center justify-center overflow-hidden rounded-lg border border-dashed',
              'text-muted-foreground transition-colors hover:border-foreground/40 hover:text-foreground',
              'focus-within:outline-none focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2',
            )}
          >
            <input
              type="file"
              accept="image/*,video/*"
              multiple
              title=""
              aria-label={t('添加图片或视频')}
              // Direct native file input overlaid over the tile (instead of `display: none` + synthetic `.click()`),
              // so Safari, desktop WeChat WebView, and Radix modal focus traps open the OS file picker reliably.
              // `capture` is intentionally omitted so mobile browsers offer both camera and library.
              className="absolute inset-0 z-10 h-full w-full cursor-pointer text-[0px] opacity-0 file:h-full file:w-full file:cursor-pointer file:border-0 file:p-0"
              onDragOver={(e) => {
                e.preventDefault();
              }}
              onDrop={(e) => {
                // Prevent native input drop from firing onChange in addition to the parent grid's onDrop.
                e.preventDefault();
              }}
              onChange={(e) => {
                if (e.target.files) addFiles(e.target.files);
                // Reset so selecting the same file twice still fires onChange.
                e.target.value = '';
              }}
            />
            <div className="pointer-events-none flex flex-col items-center gap-1">
              <Plus className="h-5 w-5" />
              <span className="text-[10px]">
                {value.length}/{max}
              </span>
            </div>
          </label>
        )}
      </div>

      {hint && (
        <p className="mt-2 flex items-center gap-1 text-[11px] text-muted-foreground">
          <ImageIcon className="h-3 w-3" />
          {hint}
        </p>
      )}
      {isDesktopWeChat && value.length < max && !disabled && (
        <p className="mt-1.5 text-[11px] leading-relaxed text-muted-foreground">
          {t('微信内置浏览器若无法点选文件，可直接将图片拖入上方框内，或点右上角用系统浏览器打开。')}
        </p>
      )}
    </div>
  );
}
