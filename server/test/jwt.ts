import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JWTVerifyGetKey } from "jose";

export const TEST_ISSUER = "https://test.supabase.co/auth/v1";

export interface TestSigner {
  jwks: JWTVerifyGetKey;
  /** Token Google hợp lệ 1 giờ cho sub/email đã cho. */
  token: (sub: string, email: string, meta?: Record<string, unknown>) => Promise<string>;
}

export async function createTestSigner(): Promise<TestSigner> {
  const kp = await generateKeyPair("ES256");
  const jwks = createLocalJWKSet({ keys: [{ ...(await exportJWK(kp.publicKey)), kid: "t", alg: "ES256" }] });
  const token = (sub: string, email: string, meta?: Record<string, unknown>) =>
    new SignJWT({ sub, email, app_metadata: { provider: "google", providers: ["google"] }, ...(meta ? { user_metadata: meta } : {}) })
      .setProtectedHeader({ alg: "ES256", kid: "t" })
      .setIssuer(TEST_ISSUER).setAudience("authenticated").setIssuedAt().setExpirationTime("1h")
      .sign(kp.privateKey);
  return { jwks, token };
}
