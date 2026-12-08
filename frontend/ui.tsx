import type { ButtonHTMLAttributes, HTMLAttributes, ReactNode } from 'react';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export const cn = (...values: ClassValue[]) => twMerge(clsx(values));
export function Button({ className, variant = 'outline', ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'outline' | 'ghost' | 'primary' }) {
  return <button type="button" className={cn('ui-button inline-flex items-center justify-center font-medium', 'button-' + variant, className)} {...props} />;
}
export function Card({ className, ...props }: HTMLAttributes<HTMLElement>) {
  return <section className={cn('card rounded-xl border', className)} {...props} />;
}
export function Badge({ children, tone = 'neutral', className }: { children: ReactNode; tone?: 'red' | 'amber' | 'green' | 'neutral'; className?: string }) {
  return <span className={cn('badge', 'tone-' + tone, className)}>{children}</span>;
}
