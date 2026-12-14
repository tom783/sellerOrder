import { createHash } from "node:crypto";
import { z } from "zod";

const documentSchema = z.strictObject({ version: z.string().min(1).max(100), content: z.string().min(1).max(200_000), required: z.boolean() });
export const consentDocumentsSchema = z.strictObject({
  terms: documentSchema.extend({ required: z.literal(true) }),
  privacyPolicy: documentSchema.extend({ required: z.literal(true) }),
  productUpdates: documentSchema.extend({ required: z.literal(false) }),
});
export const reconsentSchema = z.strictObject({
  termsVersion: z.string().min(1).max(100), termsAccepted: z.boolean(),
  privacyPolicyVersion: z.string().min(1).max(100), privacyPolicyAccepted: z.boolean(),
});
export const signupConsentSchema = reconsentSchema.extend({
  productUpdatesNoticeVersion: z.string().min(1).max(100), productUpdatesAccepted: z.boolean().default(false),
});
export type SignupConsent = z.infer<typeof signupConsentSchema>;
export type Reconsent = z.infer<typeof reconsentSchema>;
export type ConsentDocuments = z.infer<typeof consentDocumentsSchema>;

export class ConsentManifest {
  readonly revision: string;
  readonly documents: Readonly<ConsentDocuments>;
  readonly digests: Readonly<{ terms: string; privacyPolicy: string; productUpdates: string }>;
  readonly digest: string;
  constructor(revision: string, documents: ConsentDocuments) {
    this.revision = z.string().min(1).max(200).parse(revision);
    const parsed = consentDocumentsSchema.parse(documents);
    for (const document of Object.values(parsed)) Object.freeze(document);
    this.documents = Object.freeze(parsed);
    const hash = (value: string) => createHash("sha256").update(value).digest("hex");
    this.digests = Object.freeze({ terms: hash(parsed.terms.content), privacyPolicy: hash(parsed.privacyPolicy.content), productUpdates: hash(parsed.productUpdates.content) });
    this.digest = hash(JSON.stringify({ revision, documents: parsed }));
    Object.freeze(this);
  }
}
