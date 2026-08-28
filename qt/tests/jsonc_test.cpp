#include <QtTest/QtTest>

#include <QJsonDocument>

#include "Jsonc.h"

class JsoncTest : public QObject {
  Q_OBJECT

 private slots:
  void parsesCommentsAndTrailingCommas();
  void preservesCommentMarkersInsideStrings();
  void writesIndentedJsoncWithHeader();
  void rejectsMalformedJsonc();
  void rejectsUnterminatedBlockComment();
};

void JsoncTest::parsesCommentsAndTrailingCommas() {
  const QByteArray source = R"jsonc(
// UI data may contain comments.
{
  "version": 1,
  /* trailing commas are valid JSONC */
  "sessions": [],
}
)jsonc";
  QJsonDocument document;
  QString error;

  QVERIFY2(KissWorkerJsonc::parse(source, &document, &error),
           qPrintable(error));
  QCOMPARE(document.object().value("version").toInt(), 1);
  QVERIFY(document.object().value("sessions").isArray());
}

void JsoncTest::preservesCommentMarkersInsideStrings() {
  QJsonDocument document;
  QString error;

  QVERIFY2(KissWorkerJsonc::parse(
               R"jsonc({"url":"https://example.test/a//b"})jsonc",
               &document, &error),
           qPrintable(error));
  QCOMPARE(document.object().value("url").toString(),
           QString("https://example.test/a//b"));
}

void JsoncTest::writesIndentedJsoncWithHeader() {
  const QJsonDocument document(
      QJsonObject{{"version", 1}, {"enabled", true}});

  const QByteArray output = KissWorkerJsonc::toJsonc(document);
  QVERIFY(output.startsWith("// Kiss Worker JSONC"));

  QJsonDocument parsed;
  QString error;
  QVERIFY2(KissWorkerJsonc::parse(output, &parsed, &error), qPrintable(error));
  QCOMPARE(parsed.object().value("enabled").toBool(), true);
}

void JsoncTest::rejectsMalformedJsonc() {
  QJsonDocument document;
  QString error;

  QVERIFY(!KissWorkerJsonc::parse("{\"missing\":}", &document, &error));
  QVERIFY(!error.isEmpty());
}

void JsoncTest::rejectsUnterminatedBlockComment() {
  QJsonDocument document;
  QString error;

  QVERIFY(!KissWorkerJsonc::parse("{} /* unterminated", &document, &error));
  QVERIFY(!error.isEmpty());
}

QTEST_MAIN(JsoncTest)
#include "jsonc_test.moc"
