export interface AuthErrorLike {
  status?: number;
  code?: string;
  message?: string;
}

export type AuthMode = 'login' | 'register';

export function getAuthErrorMessage(error: unknown, mode: AuthMode): string {
  const fallback = mode === 'login' ? '登录失败，请稍后重试' : '注册失败，请稍后重试';
  if (!error || typeof error !== 'object') {
    return fallback;
  }

  const { status, code, message } = error as AuthErrorLike;
  const normalizedMessage = typeof message === 'string' ? message.toLowerCase() : '';

  if (
    mode === 'login' &&
    (status === 401 || code === 'INVALID_EMAIL_OR_PASSWORD' || code === 'INVALID_PASSWORD')
  ) {
    return '邮箱或密码错误';
  }

  if (
    mode === 'register' &&
    (status === 422 ||
      code === 'USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL' ||
      normalizedMessage.includes('already exists'))
  ) {
    return '该邮箱已注册，请直接登录或使用其他邮箱';
  }

  if (code === 'PASSWORD_TOO_SHORT') {
    return '密码至少需要 8 位';
  }

  if (code === 'INVALID_EMAIL') {
    return '请输入有效的邮箱地址';
  }

  return fallback;
}
