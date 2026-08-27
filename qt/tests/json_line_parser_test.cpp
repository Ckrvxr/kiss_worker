#include <QtTest/QtTest>

#include <QJsonObject>
#include <QVector>

#include "JsonLineParser.h"

class JsonLineParserTest : public QObject {
  Q_OBJECT

 private slots:
  void parsesJsonObjectsAcrossChunks();
  void reportsMalformedLinesWithoutThrowing();
  void rejectsOversizedLinesWithAndWithoutTrailingNewline();
};

void JsonLineParserTest::parsesJsonObjectsAcrossChunks() {
  QVector<QJsonObject> objects;
  QVector<QString> errors;
  JsonLineParser parser(
      [&objects](const QJsonObject &object) { objects.append(object); },
      [&errors](const QString &error) { errors.append(error); });

  parser.feed(R"({"type":"agent_start"}
{"type":"message_update","delta":"hel)"
  );
  parser.feed(R"(lo"}
)"
  );
  parser.finish();

  QCOMPARE(objects.size(), 2);
  QCOMPARE(objects.at(0).value("type").toString(), QString("agent_start"));
  QCOMPARE(objects.at(1).value("delta").toString(), QString("hello"));
  QVERIFY(errors.isEmpty());
}

void JsonLineParserTest::reportsMalformedLinesWithoutThrowing() {
  QVector<QJsonObject> objects;
  QVector<QString> errors;
  JsonLineParser parser(
      [&objects](const QJsonObject &object) { objects.append(object); },
      [&errors](const QString &error) { errors.append(error); });

  parser.feed("not-json\n{\"type\":\"agent_end\"}\n");
  parser.finish();

  QCOMPARE(objects.size(), 1);
  QCOMPARE(objects.first().value("type").toString(), QString("agent_end"));
  QCOMPARE(errors.size(), 1);
}

void JsonLineParserTest::rejectsOversizedLinesWithAndWithoutTrailingNewline() {
  QVector<QJsonObject> objects;
  QVector<QString> errors;
  JsonLineParser parser(
      [&objects](const QJsonObject &object) { objects.append(object); },
      [&errors](const QString &error) { errors.append(error); }, 4);

  parser.feed("12345\n12345");
  parser.finish();

  QVERIFY(objects.isEmpty());
  QCOMPARE(errors.size(), 2);
}

QTEST_MAIN(JsonLineParserTest)
#include "json_line_parser_test.moc"
