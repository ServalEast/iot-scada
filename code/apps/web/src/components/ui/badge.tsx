import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const badgeVariants = cva(
  'inline-flex h-[26px] items-center rounded-full px-3 text-[11px] font-medium leading-none transition-colors',
  {
    variants: {
      variant: {
        default: 'bg-brand-soft text-brand-soft-foreground',
        secondary: 'bg-subtle text-ink-secondary',
        success: 'bg-[#dcfce7] text-[#15803d] dark:bg-success/20 dark:text-success',
        warning: 'bg-[#fef3c7] text-[#b45309] dark:bg-warning/20 dark:text-warning',
        destructive: 'bg-danger-soft text-danger-soft-foreground',
        outline: 'border border-line bg-surface text-ink-secondary',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>, VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}

export { Badge, badgeVariants };
