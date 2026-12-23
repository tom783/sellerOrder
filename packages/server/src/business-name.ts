import { z } from "zod";
import { ApiError } from "./problem.ts";

// DB 계약 §20.2의 고정 코드 포인트와 서버 전용 결합 부호를 함께 제외한다.
// eslint-disable-next-line no-control-regex, no-misleading-character-class -- 계약의 코드 포인트별 검사가 필요하다.
const invisible = /^[\p{M}\u0009-\u000D\u0020\u0085\u00A0\u00AD\u034F\u061C\u115F-\u1160\u1680\u17B4-\u17B5\u180B-\u180F\u1AB0-\u1AFF\u1DC0-\u1DFF\u2000-\u200F\u2028-\u202F\u205F-\u206F\u20D0-\u20FF\u2800\u3000\u302A-\u302F\u3099-\u309A\u3164\uFE00-\uFE0F\uFE20-\uFE2F\uFEFF\uFFA0\uFFF0-\uFFFB\u{1BCA0}-\u{1BCA3}\u{1D173}-\u{1D17A}\u{E0000}-\u{E0FFF}\u0300-\u036F\u0483-\u0489]+$/u;
// eslint-disable-next-line no-control-regex -- 저장 전에 제어문자를 거부한다.
const controls = /[\u0000-\u001F\u007F-\u009F\u2028\u2029]/u;
const requestSchema = z.strictObject({ businessName: z.string() });

export function parseBusinessName(input: unknown): string {
  const parsed = requestSchema.safeParse(input);
  if (!parsed.success || !parsed.data.businessName.isWellFormed() || controls.test(parsed.data.businessName)) throw new ApiError("VALIDATION_FAILED");
  const name = parsed.data.businessName.trim().normalize("NFC");
  if ([...name].length < 1 || [...name].length > 100 || invisible.test(name)) throw new ApiError("VALIDATION_FAILED");
  return name;
}
