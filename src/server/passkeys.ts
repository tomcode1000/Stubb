/**
 * Organizer sign-in with passkeys (WebAuthn): Face ID, fingerprint or device PIN. No passwords: the
 * server keeps only each passkey's public key and use counter. Behind a port so the API's rules are
 * testable without a browser; `webauthnPasskeys` is the real one (@simplewebauthn/server).
 */
import {
  generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse, verifyRegistrationResponse,
  type AuthenticationResponseJSON, type AuthenticatorTransportFuture, type RegistrationResponseJSON,
} from "@simplewebauthn/server";

export interface StoredPasskey {
  id: string;
  accountId: string;
  /** base64url COSE public key */
  publicKey: string;
  counter: number;
  transports?: string[];
}

export interface Passkeys {
  registrationOptions(user: { id: string; name: string }): Promise<{ options: unknown; challenge: string }>;
  /** Throws unless the browser's response answers the challenge. */
  verifyRegistration(response: unknown, challenge: string): Promise<Omit<StoredPasskey, "accountId">>;
  authenticationOptions(): Promise<{ options: unknown; challenge: string }>;
  /** Throws unless the response is signed by this passkey for the challenge; returns its new counter. */
  verifyAuthentication(response: unknown, challenge: string, passkey: StoredPasskey): Promise<{ counter: number }>;
}

const b64 = (b: Uint8Array) => Buffer.from(b).toString("base64url");

/** rpID is the site's host name (e.g. "localhost", "stubb.app"); origin its full origin. */
export function webauthnPasskeys(rp: { id: string; origin: string; name?: string }): Passkeys {
  return {
    async registrationOptions(user) {
      const options = await generateRegistrationOptions({
        rpName: rp.name ?? "stubb", rpID: rp.id, userName: user.name, userID: new TextEncoder().encode(user.id),
        attestationType: "none", authenticatorSelection: { residentKey: "required", userVerification: "required" },
      });
      return { options, challenge: options.challenge };
    },
    async verifyRegistration(response, challenge) {
      const v = await verifyRegistrationResponse({ response: response as RegistrationResponseJSON, expectedChallenge: challenge, expectedOrigin: rp.origin, expectedRPID: rp.id, requireUserVerification: true });
      if (!v.verified) throw new Error("the passkey could not be verified");
      const c = v.registrationInfo.credential;
      return { id: c.id, publicKey: b64(c.publicKey), counter: c.counter, ...(c.transports ? { transports: c.transports } : {}) };
    },
    async authenticationOptions() {
      const options = await generateAuthenticationOptions({ rpID: rp.id, userVerification: "required" });
      return { options, challenge: options.challenge };
    },
    async verifyAuthentication(response, challenge, p) {
      const v = await verifyAuthenticationResponse({
        response: response as AuthenticationResponseJSON, expectedChallenge: challenge, expectedOrigin: rp.origin, expectedRPID: rp.id, requireUserVerification: true,
        credential: { id: p.id, publicKey: Buffer.from(p.publicKey, "base64url"), counter: p.counter, ...(p.transports ? { transports: p.transports as AuthenticatorTransportFuture[] } : {}) },
      });
      if (!v.verified) throw new Error("the passkey could not be verified");
      return { counter: v.authenticationInfo.newCounter };
    },
  };
}
