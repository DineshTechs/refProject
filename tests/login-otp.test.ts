import { describe, expect, it } from "vitest";
import { generateOtp, hashOtp, maskEmail, normalizeOtp, otpMatches } from "@/lib/auth/otp-code";

const SECRET = "test-secret-that-is-long-enough-1234567890";

describe("emailed sign-in codes", () => {
  it("generates 6-digit codes, keeping leading zeros", () => {
    for (let i = 0; i < 200; i++) expect(generateOtp()).toMatch(/^\d{6}$/);
  });
  it("accepts the right code, with spaces or dashes", () => {
    const hash = hashOtp(SECRET, "ch1", "012345");
    expect(otpMatches(SECRET, "ch1", "012345", hash)).toBe(true);
    expect(otpMatches(SECRET, "ch1", " 012 345 ", hash)).toBe(true);
    expect(otpMatches(SECRET, "ch1", "012-345", hash)).toBe(true);
    expect(normalizeOtp("a1b2")).toBe("12");
  });
  it("rejects wrong codes, other challenges and malformed input", () => {
    const hash = hashOtp(SECRET, "ch1", "012345");
    expect(otpMatches(SECRET, "ch1", "012346", hash)).toBe(false);
    expect(otpMatches(SECRET, "ch2", "012345", hash)).toBe(false);
    expect(otpMatches(SECRET, "ch1", "12345", hash)).toBe(false);
    expect(otpMatches(SECRET, "ch1", "", hash)).toBe(false);
    expect(otpMatches("other-secret", "ch1", "012345", hash)).toBe(false);
  });
  it("masks the email the code was sent to", () => {
    expect(maskEmail("dinesh@example.com")).toBe("di****@example.com");
    expect(maskEmail("ab@x.in")).toBe("a**@x.in");
    expect(maskEmail("a@x.in")).toBe("a**@x.in");
  });
});
