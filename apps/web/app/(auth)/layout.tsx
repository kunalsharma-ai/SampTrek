import { AuthFrame } from '@/components/auth-shell';

/**
 * Sign in, create account, forgot password and set password share one frame: the showcase panel stays in place
 * and only the form column changes, with a short exit and enter movement between the pages (components/auth-shell.tsx).
 */
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return <AuthFrame>{children}</AuthFrame>;
}
