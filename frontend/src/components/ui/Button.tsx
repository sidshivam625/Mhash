import type { ButtonHTMLAttributes } from 'react';

type Variant = 'primary' | 'secondary' | 'quiet' | 'danger';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  small?: boolean;
}

export function Button({ variant, small = false, className = '', type = 'button', ...rest }: ButtonProps) {
  const classes = ['btn', variant ? `btn--${variant}` : '', small ? 'btn--sm' : '', className].filter(Boolean).join(' ');
  return <button type={type} className={classes} {...rest} />;
}
