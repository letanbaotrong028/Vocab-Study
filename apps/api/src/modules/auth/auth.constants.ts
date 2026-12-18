export const REFRESH_TOKEN_COOKIE_NAME = 'vocabstudy_refresh_token';
export const REFRESH_TOKEN_COOKIE_PATH = '/api/v1/auth';

export const GOOGLE_ALLOWED_ISSUERS = new Set([
  'accounts.google.com',
  'https://accounts.google.com',
]);

export const AUTH_MESSAGES = {
  REGISTER_SUCCESS:
    'Đăng ký thành công. Vui lòng kiểm tra email để nhập mã OTP xác minh tài khoản.',
  RESEND_OTP_GENERIC:
    'Nếu email hợp lệ và chưa được xác minh, một mã OTP mới đã được gửi tới hộp thư của bạn.',
  FORGOT_PASSWORD_GENERIC:
    'Nếu tài khoản hợp lệ, mã OTP đặt lại mật khẩu đã được gửi tới email của bạn.',
  RESET_PASSWORD_SUCCESS: 'Đặt lại mật khẩu thành công. Vui lòng đăng nhập lại bằng mật khẩu mới.',
  INVALID_CREDENTIALS: 'Email hoặc mật khẩu không chính xác.',
} as const;
