import { loginFailure, rateLimitedMessage } from "@/services/api/authErrors";
import {
  ApiError,
  messageFromBody,
  parseRetryAfterHeader,
  apiRequest,
} from "@/services/api/client";

/**
 * The API wraps failures as `{ error: { … } }`. Reading the top level used to
 * discard `message_fa`, so "wrong password" showed a session or network error.
 */
describe("messageFromBody", () => {
  it("reads the nested error envelope", () => {
    expect(
      messageFromBody(
        {
          error: {
            code: "INVALID_CREDENTIALS",
            message: "Invalid credentials. Please verify your phone/email and password.",
            message_fa: "اطلاعات ورود نادرست است. لطفاً شماره موبایل و رمز عبور را بررسی کنید.",
          },
        },
        401,
      ),
    ).toContain("اطلاعات ورود نادرست است");
  });

  it("prefers an envelope field error when there is no top-level copy", () => {
    expect(
      messageFromBody(
        {
          error: {
            code: "VALIDATION_ERROR",
            field_errors: { password: { fa: "رمز عبور معتبر نیست.", en: "Invalid password." } },
          },
        },
        400,
      ),
    ).toBe("رمز عبور معتبر نیست.");
  });

  it("reads flat envelopes from endpoints that do not nest under error", () => {
    expect(messageFromBody({ message_fa: "موجودی کافی نیست." }, 400)).toBe("موجودی کافی نیست.");
  });

  it("maps the INVALID_CREDENTIALS 401 when the body has no copy", () => {
    expect(messageFromBody({ error: { code: "INVALID_CREDENTIALS" } }, 401)).toBe(
      "اطلاعات ورود نادرست است. شماره موبایل و رمز عبور را بررسی کنید.",
    );
  });

  it("maps a 401 with no envelope at all to invalid credentials, not a session error", () => {
    expect(messageFromBody(null, 401)).toBe(
      "اطلاعات ورود نادرست است. شماره موبایل و رمز عبور را بررسی کنید.",
    );
  });

  it("maps the rate-limit code and a bare 429", () => {
    const expected = "تعداد تلاش‌های ناموفق زیاد است. لطفاً کمی بعد دوباره تلاش کنید.";
    expect(messageFromBody({ error: { code: "TOO_MANY_ATTEMPTS" } }, 429)).toBe(expected);
    expect(messageFromBody(null, 429)).toBe(expected);
  });

  it("keeps the backend's Persian 429 copy when it sends one", () => {
    expect(
      messageFromBody({ error: { code: "TOO_MANY_ATTEMPTS", message_fa: "۳۰ ثانیه صبر کنید." } }, 429),
    ).toBe("۳۰ ثانیه صبر کنید.");
  });

  it("maps the backend's NOT_AUTHENTICATED 401 code", () => {
    expect(messageFromBody({ error: { code: "NOT_AUTHENTICATED" } }, 401)).toBe(
      "برای ادامه باید وارد حساب کاربری شوید.",
    );
  });

  it("translates known English copy instead of leaking it", () => {
    expect(messageFromBody({ message: "Invalid credentials." }, 401)).toContain("نادرست");
  });

  it("describes a non-JSON server failure without claiming the network is down", () => {
    const message = messageFromBody("<html><body>Server Error (500)</body></html>", 500);
    expect(message).toContain("خطای سرور");
    expect(message).not.toContain("اینترنت");
  });
});

describe("parseRetryAfterHeader", () => {
  it("parses delta-seconds", () => {
    expect(parseRetryAfterHeader("42")).toBe(42);
    expect(parseRetryAfterHeader(" 7 ")).toBe(7);
    expect(parseRetryAfterHeader("0")).toBe(0);
  });

  it("parses an HTTP date into a positive wait", () => {
    const future = new Date(Date.now() + 30_000).toUTCString();
    const seconds = parseRetryAfterHeader(future);
    expect(seconds).not.toBeNull();
    expect(seconds).toBeGreaterThan(0);
    expect(seconds).toBeLessThanOrEqual(30);
  });

  it("treats missing or malformed values as absent", () => {
    expect(parseRetryAfterHeader(null)).toBeNull();
    expect(parseRetryAfterHeader("")).toBeNull();
    expect(parseRetryAfterHeader("soon")).toBeNull();
  });
});

describe("apiRequest error metadata", () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it("carries Retry-After seconds on the 429 ApiError", async () => {
    globalThis.fetch = jest.fn(async () => ({
      ok: false,
      status: 429,
      headers: { get: (name: string) => (name.toLowerCase() === "retry-after" ? "42" : null) },
      text: async () => JSON.stringify({ error: { code: "TOO_MANY_ATTEMPTS" } }),
    })) as unknown as typeof fetch;

    await expect(
      apiRequest("/api/v1/auth/login/", { method: "POST", anonymous: true, body: {} }),
    ).rejects.toMatchObject({ status: 429, retryAfterSeconds: 42 });
  });

  it("falls back to a numeric retry_after body field", async () => {
    globalThis.fetch = jest.fn(async () => ({
      ok: false,
      status: 429,
      headers: { get: () => null },
      text: async () => JSON.stringify({ error: { code: "TOO_MANY_ATTEMPTS", retry_after: 15 } }),
    })) as unknown as typeof fetch;

    await expect(
      apiRequest("/api/v1/auth/login/", { method: "POST", anonymous: true, body: {} }),
    ).rejects.toMatchObject({ status: 429, retryAfterSeconds: 15 });
  });
});

describe("loginFailure", () => {
  it("turns an anonymous 401 into invalid-credentials copy on the password field", () => {
    const failure = loginFailure(new ApiError("Invalid credentials", 401, "INVALID_CREDENTIALS"));
    expect(failure.message).toBe(
      "اطلاعات ورود نادرست است. شماره موبایل و رمز عبور را بررسی کنید.",
    );
    expect(failure.field).toBe("password");
    expect(failure.retryAfterSeconds).toBeNull();
  });

  it("turns a 429 into a Persian countdown from Retry-After", () => {
    const failure = loginFailure(
      new ApiError("Too many requests", 429, "TOO_MANY_ATTEMPTS", undefined, 45),
    );
    expect(failure.retryAfterSeconds).toBe(45);
    expect(failure.field).toBeNull();
    expect(failure.message).toBe(rateLimitedMessage(45));
    expect(failure.message).toContain("۴۵");
  });

  it("still explains a 429 without a Retry-After value", () => {
    const failure = loginFailure(new ApiError("Too many requests", 429, "TOO_MANY_ATTEMPTS"));
    expect(failure.retryAfterSeconds).toBeNull();
    expect(failure.message).toContain("کمی بعد");
  });

  it("uses service copy for 503", () => {
    expect(loginFailure(new ApiError("Service Unavailable", 503)).message).toBe(
      "سرویس موقتاً در دسترس نیست. کمی بعد دوباره تلاش کنید.",
    );
  });

  it("uses connection copy for status 0", () => {
    expect(loginFailure(new ApiError("whatever", 0, "NETWORK_ERROR")).message).toBe(
      "ارتباط با سرور برقرار نشد. اتصال اینترنت خود را بررسی کنید.",
    );
  });
});
