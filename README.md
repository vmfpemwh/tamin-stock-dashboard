# Tamin Stock OS (개인 주식 투자 대시보드)

보유종목·관심종목 리서치 노트, 투자논거(`Trust / Worry / Watch`), 분기 10-Q/어닝콜 논거 대조, 매크로 지표(CNN 공포탐욕지수, VIX), 보유종목 뉴스를 한 곳에서 관리하는 1인 전용 웹 대시보드입니다.

## 빠른 실행 (로컬 프리뷰 모드)

Supabase 연결 전에도 이관된 노션 82개 종목과 수집된 매크로/재무지표로 바로 실행할 수 있습니다.

```bash
npm install
python3 workers/sync_all.py active
npm run dev
```

브라우저에서 `http://localhost:3000` 접속.

## 웹 배포 및 1인 로그인 잠금 (Supabase + Vercel)

1. **Supabase 프로젝트 생성** (무료 티어)
   - SQL Editor에서 `supabase/migrations/001_initial_schema.sql` 실행
   - Authentication → Providers → Email에서 **Allow new users to sign up** 비활성화
   - Authentication → Users에서 본인 이메일 계정 1개 직접 생성
2. **환경변수 설정** (`.env.local` 및 Vercel Project Environment Variables)
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY` (Python 워커·이관 스크립트 전용)
   - `ALLOWED_OWNER_EMAIL` (본인 이메일)
   - `FINNHUB_API_KEY` (선택, 무료 키)
   - `ANTHROPIC_API_KEY` (분기 10-Q/어닝콜 Claude 논거 대조 요약용)
3. **노션 82개 종목 1회 DB 이관**
   ```bash
   python3 workers/import_to_supabase.py
   python3 workers/sync_all.py active
   ```
4. **Vercel 배포**: 이 폴더를 private GitHub 레포에 올리고 Vercel에 연결.
5. **일간 자동 동기화**: GitHub Actions Secrets에 위 환경변수를 등록하면 `.github/workflows/daily-sync.yml`이 미국 장 마감 후 매일 자동 실행됩니다.
