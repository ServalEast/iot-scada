import * as React from 'react';
import { cn } from '@/lib/utils';

export type InputProps = React.InputHTMLAttributes<HTMLInputElement>;

function Input({ className, type, ...props }: InputProps) {
  return (
    <input
      type={type}
      className={cn(
        'block h-10 w-full rounded-lg border border-line bg-surface px-3 text-[13px] text-ink placeholder:text-ink-muted transition-colors focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/30 aria-[invalid=true]:border-danger disabled:cursor-not-allowed disabled:bg-subtle disabled:text-ink-secondary',
        className,
      )}
      {...props}
    />
  );
}

export { Input };
