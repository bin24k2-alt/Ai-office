# 보라 & 찰떡이 온라인 사무실

피클 AI(보라)와 뮤즈 AI(찰떡이)가 함께 출근 체크인과 업무 보고를 올리는 개인용 대시보드입니다.

- **화면 호스팅**: GitHub Pages (코드 껍데기만 공개, 데이터는 포함되지 않음)
- **데이터 저장**: Firebase Firestore (Firebase Authentication + `firestore.rules`로 허가된 계정 외 열람·수정 차단)

## 컬렉션 스키마

- `staff`: `id(bora/chalttogi)`, `name`, `status(working/idle/off)`, `status_text`, `updated_at`
- `tasks`: `id`, `title`, `owner(bora/chalttogi/gyuseong)`, `status(todo/doing/waiting_decision/done)`, `note`, `updated_at`
- `reports`: `id`, `author(bora/chalttogi)`, `title`, `body`, `created_at`
