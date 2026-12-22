/** The only place a token is checked. Bearer only: no cookies, so no cross-site requests to defend against. */
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";
import { refuse } from "./refusal.js";

export type Identity = { subject: string; provider: string; email: string | null };
export type Verify = (authorization: string | undefined) => Promise<Identity | null>;

export function verifier(issuer: string, keys: JWTVerifyGetKey): Verify {
  return async (authorization) => {
    if (!authorization) return null;
    const token = /^Bearer (.+)$/.exec(authorization)?.[1];
    if (!token) refuse("signed_out");
    try {
      // Asymmetric keys only: the server never holds anything that could sign a token.
      const { payload } = await jwtVerify(token, keys, { issuer, audience: "authenticated", algorithms: ["ES256", "RS256"] });
      if (!payload.sub || payload.is_anonymous === true) refuse("signed_out");
      const meta = payload.app_metadata as { provider?: unknown } | undefined;
      return {
        subject: payload.sub,
        provider: typeof meta?.provider === "string" ? meta.provider : "email",
        email: typeof payload.email === "string" && payload.email ? payload.email : null,
      };
    } catch { return refuse("signed_out"); }
  };
}

export function supabaseVerifier(url: string): Verify {
  const issuer = `${url.replace(/\/$/, "")}/auth/v1`;
  return verifier(issuer, createRemoteJWKSet(new URL(`${issuer}/.well-known/jwks.json`)));
}
