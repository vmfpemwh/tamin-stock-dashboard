import { NextResponse } from "next/server";
import {
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
} from "@simplewebauthn/server";
import type { AuthenticationResponseJSON } from "@simplewebauthn/server";
import {
  createSupabaseServerClient,
  isSupabaseServerConfigured,
} from "@/lib/supabase/server";
import { getRpConfig } from "@/lib/webauthn-helpers";

export async function GET(req: Request) {
  if (!isSupabaseServerConfigured()) {
    return NextResponse.json({ error: "Supabase 미설정" }, { status: 400 });
  }
  const sb = await createSupabaseServerClient();
  const {
    data: { user },
  } = await sb.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
  }

  const { data: passkeys } = await sb
    .from("user_passkeys")
    .select("credential_id, transports")
    .eq("user_id", user.id);

  if (!passkeys || passkeys.length === 0) {
    return NextResponse.json(
      { error: "등록된 Face ID / Touch ID 패스키가 없습니다." },
      { status: 404 }
    );
  }

  const { rpID } = getRpConfig(req);
  const options = await generateAuthenticationOptions({
    rpID,
    userVerification: "required",
    allowCredentials: passkeys.map(
      (p: { credential_id: string; transports?: string[] }) => ({
        id: p.credential_id,
      })
    ),
  });

  await sb
    .from("webauthn_challenges")
    .delete()
    .eq("user_id", user.id)
    .eq("purpose", "authenticate");

  await sb.from("webauthn_challenges").insert({
    user_id: user.id,
    challenge: options.challenge,
    purpose: "authenticate",
    expires_at: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
  });

  return NextResponse.json(options);
}

export async function POST(req: Request) {
  if (!isSupabaseServerConfigured()) {
    return NextResponse.json({ error: "Supabase 미설정" }, { status: 400 });
  }
  const sb = await createSupabaseServerClient();
  const {
    data: { user },
  } = await sb.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
  }

  const body = (await req.json()) as { response: AuthenticationResponseJSON };
  if (!body?.response?.id) {
    return NextResponse.json({ error: "인증 응답이 올바르지 않습니다." }, { status: 400 });
  }

  const [{ data: challengeRow }, { data: passkeyRow }] = await Promise.all([
    sb
      .from("webauthn_challenges")
      .select("id, challenge, expires_at")
      .eq("user_id", user.id)
      .eq("purpose", "authenticate")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    sb
      .from("user_passkeys")
      .select("id, credential_id, public_key, counter, transports")
      .eq("user_id", user.id)
      .eq("credential_id", body.response.id)
      .maybeSingle(),
  ]);

  if (
    !challengeRow ||
    new Date(challengeRow.expires_at).getTime() < Date.now()
  ) {
    return NextResponse.json(
      { error: "인증 요청이 만료되었습니다. 다시 시도해 주세요." },
      { status: 400 }
    );
  }
  if (!passkeyRow) {
    return NextResponse.json(
      { error: "이 기기에 등록된 패스키를 찾을 수 없습니다." },
      { status: 404 }
    );
  }

  const { rpID, origin } = getRpConfig(req);

  try {
    const verification = await verifyAuthenticationResponse({
      response: body.response,
      expectedChallenge: challengeRow.challenge,
      expectedOrigin: origin,
      expectedRPID: rpID,
      requireUserVerification: true,
      credential: {
        id: passkeyRow.credential_id,
        publicKey: new Uint8Array(Buffer.from(passkeyRow.public_key, "base64")),
        counter: Number(passkeyRow.counter ?? 0),
      },
    });

    if (!verification.verified) {
      return NextResponse.json(
        { error: "생체인증 확인에 실패했습니다." },
        { status: 401 }
      );
    }

    await Promise.all([
      sb
        .from("user_passkeys")
        .update({
          counter: verification.authenticationInfo.newCounter,
          last_used_at: new Date().toISOString(),
        })
        .eq("id", passkeyRow.id),
      sb.from("webauthn_challenges").delete().eq("id", challengeRow.id),
    ]);

    return NextResponse.json({ verified: true });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "생체인증 검증에 실패했습니다.",
      },
      { status: 401 }
    );
  }
}
