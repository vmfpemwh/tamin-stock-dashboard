import { NextResponse } from "next/server";
import { updateSettings } from "@/lib/store";

export async function PATCH(request: Request) {
  try {
    const body = await request.json();
    const settings = await updateSettings(body);
    return NextResponse.json({ settings });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "설정 저장 실패" },
      { status: 500 }
    );
  }
}
