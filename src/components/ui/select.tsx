import * as React from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface SelectProps
  extends Omit<React.SelectHTMLAttributes<HTMLSelectElement>, 'size'> {
  size?: 'md' | 'sm';
  wrapperClassName?: string;
}

const Select = React.forwardRef<HTMLSelectElement, SelectProps>(
  ({ className, wrapperClassName, size = 'md', children, ...props }, ref) => {
    return (
      <div className={cn('relative w-full', wrapperClassName)}>
        <select
          ref={ref}
          className={cn(
            'w-full appearance-none truncate rounded-xl border border-border/85 bg-background py-0 leading-normal text-foreground/95',
            size === 'sm'
              ? 'h-9 pl-3 pr-8 text-[13px]'
              : 'h-11 pl-3.5 pr-9 text-[16px] md:h-10 md:text-[14px]',
            'hover:border-foreground/25',
            'focus-visible:border-foreground/45 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-foreground/[0.06]',
            'disabled:cursor-not-allowed disabled:opacity-60',
            'transition-[border-color,box-shadow,background-color] duration-200',
            className,
          )}
          {...props}
        >
          {children}
        </select>
        <ChevronDown
          aria-hidden
          className={cn(
            'pointer-events-none absolute top-1/2 -translate-y-1/2 text-muted-foreground/80',
            size === 'sm' ? 'right-2.5 h-3.5 w-3.5' : 'right-3 h-4 w-4',
          )}
        />
      </div>
    );
  },
);
Select.displayName = 'Select';

export { Select };
