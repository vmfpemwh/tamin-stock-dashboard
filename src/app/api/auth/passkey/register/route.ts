import { NextResponse } from "next/server";
import {
  generateRegistrationOptions,
  verifyRegistrationResponse,
} from "@simplewebauthn/server";
import type { RegistrationResponseJSON } from "@simplewebauthn/server";
import {
  createSupabaseServerClient,
  isSupabaseServerConfigured,
} from "@/lib/supabase/server";
import { detectDeviceLabel, getRpConfig } from "@/lib/webauthn-helpers";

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

  const { rpID, rpName } = getRpConfig(req);
  const { data: existing } = await sb
    .from("user_passkeys")
    .select("credential_id, transports")
    .eq("user_id", user.id);

  const options = await generateRegistrationOptions({
    rpName,
    rpID,
    userName: user.email || "owner",
    userDisplayName: "Tamin Stock OS Owner",
    attestationType: "none",
    excludeCredentials: (existing ?? []).map(
      (row: { credential_id: string; transports?: string[] }) => ({
        id: row.credential_id,
      })
    ),
    authenticatorSelection: {
      authenticatorAttachment: "platform",
      userVerification: "required",
      residentKey: "preferred",
    },
  });

  // Clean old registration challenges and store fresh challenge (5 min expiry)
  await sb
    .from("webauthn_challenges")
    .delete()
    .eq("user_id", user.id)
    .eq("purpose", "register");

  const expiresAt = new Date(Date.now() + 5 * 60 * 1000).toISOString();
  await sb.from("webauthn_challenges").insert({
    user_id: user.id,
    challenge: options.challenge,
    purpose: "register",
    expires_at: expiresAt,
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

  const body = (await req.json()) as {
    response: RegistrationResponseJSON;
    deviceName?: string;
  };
  if (!body?.response) {
    return NextResponse.json({ error: "등록 응답이 비어 있습니다." }, { status: 400 });
  }

  const { data: challengeRow } = await sb
    .from("webauthn_challenges")
    .select("id, challenge, expires_at")
    .eq("user_id", user.id)
    .eq("purpose", "register")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (
    !challengeRow ||
    new Date(challengeRow.expires_at).getTime() < Date.now()
  ) {
    return NextResponse.json(
      { error: "인증 요청이 만료되었습니다. 다시 시도해 주세요." },
      { status: 400 }
    );
  }

  const { rpID, origin } = getRpConfig(req);

  try {
    const verification = await verifyRegistrationResponse({
      response: body.response,
      expectedChallenge: challengeRow.challenge,
      expectedOrigin: origin,
      expectedRPID: rpID,
      requireUserVerification: true,
    });

    if (!verification.verified || !verification.registrationInfo) {
      return NextResponse.json(
        { error: "생체인증 등록 검증에 실패했습니다." },
        { status: 400 }
      );
    }

    const { credential } = verification.registrationInfo;
    const pubKeyBase64 = Buffer.from(credential.publicKey).toString("base64");
    const deviceName =
      body.deviceName?.trim() ||
      detectDeviceLabel(req.headers.get("user-agent") || "");

    const { data: saved, error: insertErr } = await sb
      .from("user_passkeys")
      .upsert(
        {
          user_id: user.id,
          credential_id: credential.id,
          public_key: pubKeyBase64,
          counter: credential.counter,
          transports: credential.transports ?? [],
          device_name: deviceName,
          last_used_at: new Date().toISOString(),
        },
        { onConflict: "credential_id" }
      )
      .select("id, device_name, created_at, last_used_at")
      .single();

    await sb.from("webauthn_challenges").delete().eq("id", challengeRow.id);

    if (insertErr) {
      return NextResponse.json({ error: insertErr.message }, { status: 500 });
    }
    return NextResponse.json({ verified: true, passkey: saved });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "패스키 등록 중 오류가 발생했습니다.",
      },
      { status: 400 }
    );
  }
}

export async function DELETE(req: Request) {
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
  const { searchParams } = new URL(req.url);
  const id = searchParams.get("id");
  if (!id) {
    return NextResponse.json({ error: "id가 필요합니다." }, { status: 400 });
  }
  const { error } = await sb
    .from("user_passkeys")
    .delete()
    .eq("id", id)
    .eq("user_id", user.id);
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
