"""Translations added by the pairing recovery message."""

import json


PAIRING_KEY = "9466b553be3df3d3"
PAIRING_TRANSLATIONS = {
    "de": "Der Pairing-Code ist ungültig oder abgelaufen. Führe ./roam.sh connect im Connector-Checkout aus und gib anschließend innerhalb von zehn Minuten einen neuen Code ein.",
    "en": "Pairing code is invalid or expired. Run ./roam.sh connect from the connector checkout, then enter a new code within ten minutes.",
    "es": "El código de vinculación no es válido o ha caducado. Ejecuta ./roam.sh connect desde el checkout del conector y, después, introduce un código nuevo en un plazo de diez minutos.",
    "fr": "Le code d’association est invalide ou a expiré. Exécutez ./roam.sh connect depuis le checkout du connecteur, puis saisissez un nouveau code dans les dix minutes.",
    "ja": "ペアリングコードが無効か期限切れです。コネクターのチェックアウトで ./roam.sh connect を実行し、10分以内に新しいコードを入力してください。",
    "ko": "페어링 코드가 올바르지 않거나 만료되었습니다. 커넥터 체크아웃에서 ./roam.sh connect를 실행한 다음 10분 안에 새 코드를 입력하세요.",
    "pl": "Kod parowania jest nieprawidłowy lub wygasł. Uruchom ./roam.sh connect w katalogu checkout konektora, a następnie wprowadź nowy kod w ciągu dziesięciu minut.",
    "pt-BR": "O código de pareamento é inválido ou expirou. Execute ./roam.sh connect no checkout do conector e insira um novo código em até dez minutos.",
    "ru": "Код сопряжения недействителен или истёк. Выполните ./roam.sh connect в каталоге checkout коннектора, затем введите новый код в течение десяти минут.",
    "sv": "Parkopplingskoden är ogiltig eller har gått ut. Kör ./roam.sh connect från connectorns checkout och ange sedan en ny kod inom tio minuter.",
    "zh": "配对代码无效或已过期。请在连接器的 checkout 目录中运行 ./roam.sh connect，然后在十分钟内输入新代码。",
}


def append_pairing_translation(raw: str, locale: str) -> str:
    """Append the pairing message while preserving the catalog's formatting."""
    try:
        value = PAIRING_TRANSLATIONS[locale]
    except KeyError as error:
        raise ValueError("Unsupported pairing translation locale: " + locale) from error
    target = json.loads(raw)
    if PAIRING_KEY in target:
        if target[PAIRING_KEY] != value:
            raise ValueError("Pairing translation key collision: " + PAIRING_KEY)
        return raw
    text = raw.rstrip().removesuffix("}").rstrip()
    result = (
        text
        + (",\n" if target else "\n")
        + "  "
        + json.dumps(PAIRING_KEY)
        + ": "
        + json.dumps(value, ensure_ascii=False)
        + "\n}\n"
    )
    if json.loads(result).get(PAIRING_KEY) != value:
        raise ValueError("Unexpected pairing translation change")
    return result
