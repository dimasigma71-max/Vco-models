# VCO Android APK — сборка

`VCO.apk` — установочный Android-пакет игры (WebView-оболочка, пакет `com.vco.online`, название «VCO Online»).
Игра целиком внутри APK (three.js, модели, звуки) — **работает без интернета**.

## Как собрать
`bash tools/apk/build.sh` (см. комментарии в скрипте: jdk4py + apktool/apksigner из npm).
Манифест и smali-исходники оболочки лежат рядом. Подпись v1+v2+v3 (apksigner).

## Что внутри оболочки
- `MainActivity` — полноэкранная WebView, экран не гаснет, кнопка «назад» сворачивает игру
- `VcoChrome` — диалоги alert/confirm/prompt (работы, смена ника)
- localStorage включён (аккаунты), загрузка `file:///android_asset/index.html`

## Установка на телефон
Файл `VCO.apk` в корне репозитория: скачать → открыть → разрешить «установку из неизвестных источников» → Установить.

## Выпуск новой версии
1. Увеличь `versionCode` и `versionName` в `apktool.yml`.
2. `python3 tools/apk/make-assets.py`, затем `bash tools/apk/build.sh`. Скрипт сам выравнивает APK (`zipalign.py`) — без этого Android 11+ его не поставит.
3. Скопируй APK в корень и создай релиз: `gh release create v1.2 VCO.apk`. Ссылка `releases/latest/download/VCO.apk` всегда ведёт на последнюю версию.

## Подпись
Ключ `tools/apk/vco.keystore` в Git не попадает. Пока сборка идёт с одним и тем же ключом, новый APK ставится поверх старого и прогресс сохраняется. Если ключа нет, `build.sh` создаст новый — тогда прежнюю версию придётся удалить с телефона (аккаунты и прогресс при этом сотрутся).
