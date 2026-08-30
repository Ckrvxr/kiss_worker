#include <QtTest/QtTest>

#include <QDir>
#include <QJsonArray>
#include <QFileInfo>
#include <QJsonDocument>
#include <QJsonObject>
#include <QFile>
#include <QSignalSpy>
#include <QTcpServer>
#include <QTcpSocket>
#include <QTemporaryDir>
#include <QTimer>

#include "PiControlProcess.h"

class PiNodeSidecarTest : public QObject {
  Q_OBJECT

 private slots:
  void opensSessionThroughPiSdk();
  void listsModelsThroughTheSamePiSdkProcess();
  void storesApiKeyInsideThePrivatePiRoot();
  void refreshesAndPersistsCustomProviderModels();
};

namespace {

QJsonObject waitForEvent(QSignalSpy &spy, const QString &type) {
  for (int attempt = 0; attempt < 60; ++attempt) {
    for (const QList<QVariant> &arguments : spy) {
      const QJsonObject event = arguments.first().toJsonObject();
      if (event.value(QStringLiteral("type")).toString() == type) return event;
    }
    spy.wait(100);
  }
  return {};
}

QJsonObject waitForResponse(QSignalSpy &spy, const QString &id) {
  for (int attempt = 0; attempt < 60; ++attempt) {
    for (const QList<QVariant> &arguments : spy) {
      const QJsonObject event = arguments.first().toJsonObject();
      if (event.value(QStringLiteral("type")).toString() == "response" &&
          event.value(QStringLiteral("id")).toString() == id) {
        return event;
      }
    }
    spy.wait(100);
  }
  return {};
}

QJsonObject waitForTextDelta(QSignalSpy &spy, const QString &text) {
  for (int attempt = 0; attempt < 100; ++attempt) {
    for (const QList<QVariant> &arguments : spy) {
      const QJsonObject event = arguments.first().toJsonObject();
      if (event.value(QStringLiteral("type")).toString() !=
          QStringLiteral("message_update")) {
        continue;
      }
      const QJsonObject messageEvent =
          event.value(QStringLiteral("assistantMessageEvent")).toObject();
      if (messageEvent.value(QStringLiteral("type")).toString() ==
              QStringLiteral("text_delta") &&
          messageEvent.value(QStringLiteral("delta")).toString() == text) {
        return event;
      }
    }
    spy.wait(100);
  }
  return {};
}

bool hasTextDelta(const QSignalSpy &spy, const QString &text) {
  for (const QList<QVariant> &arguments : spy) {
    const QJsonObject event = arguments.first().toJsonObject();
    if (event.value(QStringLiteral("type")).toString() !=
        QStringLiteral("message_update")) {
      continue;
    }
    const QJsonObject messageEvent =
        event.value(QStringLiteral("assistantMessageEvent")).toObject();
    if (messageEvent.value(QStringLiteral("type")).toString() ==
            QStringLiteral("text_delta") &&
        messageEvent.value(QStringLiteral("delta")).toString() == text) {
      return true;
    }
  }
  return false;
}

}  // namespace

void PiNodeSidecarTest::opensSessionThroughPiSdk() {
  QTemporaryDir project;
  QTemporaryDir agentDir;
  QTemporaryDir sessionDir;
  QVERIFY(project.isValid());
  QVERIFY(agentDir.isValid());
  QVERIFY(sessionDir.isValid());

  PiControlProcess process;
  QSignalSpy events(&process, &PiControlProcess::jsonObjectReceived);
  QString error;
  QVERIFY2(process.start({}, agentDir.path(), &error), qPrintable(error));
  QVERIFY2(!waitForEvent(events, QStringLiteral("ready")).isEmpty(),
           "Pi SDK sidecar did not become ready.");

  QVERIFY(process.send({
      {QStringLiteral("type"), QStringLiteral("open_session")},
      {QStringLiteral("id"), QStringLiteral("open-session")},
      {QStringLiteral("projectPath"),
       QFileInfo(project.path()).canonicalFilePath()},
      {QStringLiteral("sessionId"), QStringLiteral("sdk-session")},
      {QStringLiteral("agentDir"),
       QFileInfo(agentDir.path()).canonicalFilePath()},
      {QStringLiteral("sessionDir"),
       QFileInfo(sessionDir.path()).canonicalFilePath()},
  }));

  const QJsonObject ready =
      waitForEvent(events, QStringLiteral("session_ready"));
  QVERIFY2(!ready.isEmpty(), "Pi SDK sidecar did not open a session.");
  QCOMPARE(ready.value(QStringLiteral("sessionId")).toString(),
           QStringLiteral("sdk-session"));
  QVERIFY(ready.value(QStringLiteral("history")).toObject()
              .value(QStringLiteral("messages"))
              .isArray());

  process.stop();
}

void PiNodeSidecarTest::listsModelsThroughTheSamePiSdkProcess() {
  QTemporaryDir agentDir;
  QVERIFY(agentDir.isValid());

  PiControlProcess process;
  QSignalSpy events(&process, &PiControlProcess::jsonObjectReceived);
  QString error;
  QVERIFY2(process.start({}, agentDir.path(), &error), qPrintable(error));
  QVERIFY(!waitForEvent(events, QStringLiteral("ready")).isEmpty());

  QVERIFY(process.send({
      {QStringLiteral("type"), QStringLiteral("catalog")},
      {QStringLiteral("scope"), QStringLiteral("model")},
      {QStringLiteral("id"), QStringLiteral("catalog")},
  }));
  const QJsonObject response =
      waitForResponse(events, QStringLiteral("catalog"));
  QVERIFY2(!response.isEmpty(), "Pi SDK sidecar did not return a catalog.");
  QVERIFY(response.value(QStringLiteral("success")).toBool());
  const QJsonObject data = response.value(QStringLiteral("data")).toObject();
  QCOMPARE(data.value(QStringLiteral("providers")).toArray().size(), 0);
  QVERIFY(data.value(QStringLiteral("providerPresets")).toArray().size() > 0);

  process.stop();
}

void PiNodeSidecarTest::storesApiKeyInsideThePrivatePiRoot() {
  QTemporaryDir agentDir;
  QVERIFY(agentDir.isValid());

  PiControlProcess process;
  QSignalSpy events(&process, &PiControlProcess::jsonObjectReceived);
  QString error;
  QVERIFY2(process.start({}, agentDir.path(), &error), qPrintable(error));
  QVERIFY(!waitForEvent(events, QStringLiteral("ready")).isEmpty());

  const QString testKey = QStringLiteral("sidecar-test-key");
  QVERIFY(process.send({
      {QStringLiteral("type"), QStringLiteral("set_api_key")},
      {QStringLiteral("scope"), QStringLiteral("model")},
      {QStringLiteral("id"), QStringLiteral("key")},
      {QStringLiteral("providerId"), QStringLiteral("anthropic")},
      {QStringLiteral("apiKey"), testKey},
  }));
  const QJsonObject response = waitForResponse(events, QStringLiteral("key"));
  QVERIFY2(!response.isEmpty(), "Pi SDK sidecar did not save the API key.");
  QVERIFY(response.value(QStringLiteral("success")).toBool());
  QVERIFY(!QJsonDocument(response).toJson().contains(testKey.toUtf8()));

  QFile authFile(QDir(agentDir.path()).filePath(QStringLiteral("auth.json")));
  QVERIFY(authFile.exists());
  QVERIFY(authFile.open(QIODevice::ReadOnly));
  QVERIFY(authFile.readAll().contains(testKey.toUtf8()));
  process.stop();
}

void PiNodeSidecarTest::refreshesAndPersistsCustomProviderModels() {
  QTemporaryDir agentDir;
  QVERIFY(agentDir.isValid());

  QTcpServer server;
  QVERIFY(server.listen(QHostAddress::LocalHost));
  QByteArray lastRequest;
  int requestCount = 0;
  connect(&server, &QTcpServer::newConnection, &server, [&]() {
    auto *socket = server.nextPendingConnection();
    lastRequest.clear();
    ++requestCount;
    const bool hasDisappeared = requestCount >= 3;
    connect(socket, &QTcpSocket::readyRead, socket,
            [socket, &lastRequest, hasDisappeared]() {
      lastRequest += socket->readAll();
      if (socket->property("kissResponded").toBool() ||
          !lastRequest.contains("\r\n\r\n")) {
        return;
      }
      socket->setProperty("kissResponded", true);
      const bool isCompletion = lastRequest.contains("/chat/completions");
      const QByteArray firstChunk =
          "data: {\"id\":\"chatcmpl-test\",\"object\":\"chat.completion.chunk\",\"created\":1,\"model\":\"remote-model\",\"choices\":[{\"index\":0,\"delta\":{\"role\":\"assistant\",\"content\":\"hello \"},\"finish_reason\":null}]}\n\n";
      const QByteArray remainingChunks =
          "data: {\"id\":\"chatcmpl-test\",\"object\":\"chat.completion.chunk\",\"created\":1,\"model\":\"remote-model\",\"choices\":[{\"index\":0,\"delta\":{\"content\":\"from Pi\"},\"finish_reason\":null}]}\n\n"
          "data: {\"id\":\"chatcmpl-test\",\"object\":\"chat.completion.chunk\",\"created\":1,\"model\":\"remote-model\",\"choices\":[{\"index\":0,\"delta\":{},\"finish_reason\":\"stop\"}]}\n\n"
          "data: [DONE]\n\n";
      const QByteArray body = isCompletion
          ? firstChunk + remainingChunks
          : (hasDisappeared
                 ? QByteArray(R"({"data":[{"id":"new-model","name":"New Model"}]})")
                 : QByteArray(R"({"data":[{"id":"remote-model","name":"Remote Model","reasoning":true,"input":["text"]}]})"));
      const QByteArray contentType = isCompletion
          ? QByteArray("text/event-stream")
          : QByteArray("application/json");
      const QByteArray response =
          "HTTP/1.1 200 OK\r\nContent-Type: " + contentType +
          "\r\nContent-Length: " +
          QByteArray::number(body.size()) + "\r\nConnection: close\r\n\r\n" + body;
      if (!isCompletion) {
        socket->write(response);
        socket->disconnectFromHost();
        return;
      }

      const QByteArray headers =
          "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nContent-Length: " +
          QByteArray::number(body.size()) +
          "\r\nConnection: close\r\n\r\n";
      socket->write(headers + firstChunk);
      QTimer::singleShot(250, socket, [socket, remainingChunks]() {
        if (socket->state() == QAbstractSocket::UnconnectedState) return;
        socket->write(remainingChunks);
        socket->disconnectFromHost();
      });
    });
  });

  PiControlProcess process;
  QSignalSpy events(&process, &PiControlProcess::jsonObjectReceived);
  QString error;
  QVERIFY2(process.start({}, agentDir.path(), &error), qPrintable(error));
  QVERIFY(!waitForEvent(events, QStringLiteral("ready")).isEmpty());

  const QString endpoint =
      QStringLiteral("http://127.0.0.1:%1").arg(server.serverPort());
  QVERIFY(process.send({
      {QStringLiteral("type"), QStringLiteral("save_provider")},
      {QStringLiteral("scope"), QStringLiteral("model")},
      {QStringLiteral("id"), QStringLiteral("custom-provider")},
      {QStringLiteral("config"),
       QJsonObject{{QStringLiteral("providerId"), QStringLiteral("local-test")},
                   {QStringLiteral("name"), QStringLiteral("Local Test")},
                   {QStringLiteral("baseUrl"), endpoint},
                   {QStringLiteral("modelsUrl"), endpoint + QStringLiteral("/models")},
                   {QStringLiteral("apiFormat"),
                    QStringLiteral("openai-completions")},
                   {QStringLiteral("authHeaderName"),
                    QStringLiteral("X-Kiss-Test-Key")}}},
  }));
  const QJsonObject providerResponse =
      waitForResponse(events, QStringLiteral("custom-provider"));
  QVERIFY2(!providerResponse.isEmpty(), "Custom provider response is missing.");
  QVERIFY(providerResponse.value(QStringLiteral("success")).toBool());
  const QJsonObject providerData =
      providerResponse.value(QStringLiteral("data")).toObject();
  QVERIFY(providerData.value(QStringLiteral("models")).toArray().size() > 0);
  bool foundRemoteModel = false;
  for (const QJsonValue &model :
       providerData.value(QStringLiteral("models")).toArray()) {
    if (model.toObject().value(QStringLiteral("provider")).toString() ==
            QStringLiteral("local-test") &&
        model.toObject().value(QStringLiteral("id")).toString() ==
            QStringLiteral("remote-model")) {
      foundRemoteModel = true;
      break;
    }
  }
  QVERIFY(foundRemoteModel);

  QVERIFY(process.send({
      {QStringLiteral("type"), QStringLiteral("set_provider_order")},
      {QStringLiteral("scope"), QStringLiteral("model")},
      {QStringLiteral("id"), QStringLiteral("provider-order")},
      {QStringLiteral("providerIds"), QJsonArray{QStringLiteral("local-test")}},
  }));
  const QJsonObject orderResponse =
      waitForResponse(events, QStringLiteral("provider-order"));
  QVERIFY2(!orderResponse.isEmpty(), "Provider order response is missing.");
  QVERIFY(orderResponse.value(QStringLiteral("success")).toBool());
  const QJsonArray orderedProviders =
      orderResponse.value(QStringLiteral("data"))
          .toObject()
          .value(QStringLiteral("providers"))
          .toArray();
  QCOMPARE(orderedProviders.size(), 1);
  QCOMPARE(orderedProviders.first().toObject()
               .value(QStringLiteral("availableModelCount"))
               .toInt(),
           1);

  QVERIFY(process.send({
      {QStringLiteral("type"), QStringLiteral("set_api_key")},
      {QStringLiteral("scope"), QStringLiteral("model")},
      {QStringLiteral("id"), QStringLiteral("custom-key")},
      {QStringLiteral("providerId"), QStringLiteral("local-test")},
      {QStringLiteral("apiKey"), QStringLiteral("sidecar-test-key")},
  }));
  const QJsonObject keyResponse =
      waitForResponse(events, QStringLiteral("custom-key"));
  QVERIFY2(!keyResponse.isEmpty(), "Custom provider key response is missing.");
  QVERIFY(keyResponse.value(QStringLiteral("success")).toBool());
  QVERIFY(lastRequest.contains("X-Kiss-Test-Key: sidecar-test-key"));

  QTemporaryDir project;
  QTemporaryDir sessionDir;
  QVERIFY(project.isValid());
  QVERIFY(sessionDir.isValid());
  QVERIFY(process.send({
      {QStringLiteral("type"), QStringLiteral("open_session")},
      {QStringLiteral("id"), QStringLiteral("open-custom-session")},
      {QStringLiteral("projectPath"),
       QFileInfo(project.path()).canonicalFilePath()},
      {QStringLiteral("sessionId"), QStringLiteral("custom-session")},
      {QStringLiteral("agentDir"),
       QFileInfo(agentDir.path()).canonicalFilePath()},
      {QStringLiteral("sessionDir"),
       QFileInfo(sessionDir.path()).canonicalFilePath()},
      {QStringLiteral("provider"), QStringLiteral("local-test")},
      {QStringLiteral("modelId"), QStringLiteral("remote-model")},
  }));
  const QJsonObject customSession =
      waitForEvent(events, QStringLiteral("session_ready"));
  QVERIFY2(!customSession.isEmpty(),
           "Pi SDK sidecar did not open the custom-provider session.");
  QCOMPARE(customSession.value(QStringLiteral("model")).toObject()
               .value(QStringLiteral("id"))
               .toString(),
           QStringLiteral("remote-model"));

  QVERIFY(process.send({
      {QStringLiteral("type"), QStringLiteral("prompt")},
      {QStringLiteral("id"), QStringLiteral("custom-prompt")},
      {QStringLiteral("sessionId"), QStringLiteral("custom-session")},
      {QStringLiteral("message"), QStringLiteral("hello")},
      {QStringLiteral("turnId"), QStringLiteral("custom-turn-1")},
  }));
  const QJsonObject promptResponse =
      waitForResponse(events, QStringLiteral("custom-prompt"));
  QVERIFY2(!promptResponse.isEmpty(),
           "Pi SDK sidecar did not accept the custom-provider prompt.");
  QVERIFY(promptResponse.value(QStringLiteral("success")).toBool());
  const QJsonObject firstDelta =
      waitForTextDelta(events, QStringLiteral("hello "));
  QVERIFY2(!firstDelta.isEmpty(),
           "Pi SDK sidecar did not stream the first custom-provider response frame.");
  QVERIFY(process.send({
      {QStringLiteral("type"), QStringLiteral("prompt")},
      {QStringLiteral("id"), QStringLiteral("overlapping-prompt")},
      {QStringLiteral("sessionId"), QStringLiteral("custom-session")},
      {QStringLiteral("message"), QStringLiteral("should be rejected")},
      {QStringLiteral("turnId"), QStringLiteral("custom-turn-overlap")},
  }));
  const QJsonObject overlappingResponse =
      waitForResponse(events, QStringLiteral("overlapping-prompt"));
  QVERIFY(!overlappingResponse.isEmpty());
  QVERIFY(!overlappingResponse.value(QStringLiteral("success")).toBool());
  QCOMPARE(overlappingResponse.value(QStringLiteral("turnId")).toString(),
           QStringLiteral("custom-turn-overlap"));
  QVERIFY(!hasTextDelta(events, QStringLiteral("from Pi")));
  const QJsonObject secondDelta =
      waitForTextDelta(events, QStringLiteral("from Pi"));
  QVERIFY2(!secondDelta.isEmpty(),
           "Pi SDK sidecar did not stream the second custom-provider response frame.");
  QVERIFY(!firstDelta.value(QStringLiteral("eventId")).toString().isEmpty());
  QCOMPARE(firstDelta.value(QStringLiteral("turnId")).toString(),
           QStringLiteral("custom-turn-1"));
  QVERIFY(!firstDelta.value(QStringLiteral("messageId")).toString().isEmpty());
  QCOMPARE(secondDelta.value(QStringLiteral("turnId")).toString(),
           firstDelta.value(QStringLiteral("turnId")).toString());
  QCOMPARE(secondDelta.value(QStringLiteral("messageId")).toString(),
           firstDelta.value(QStringLiteral("messageId")).toString());
  const QJsonObject finalMessage =
      waitForEvent(events, QStringLiteral("assistant_message_end"));
  QVERIFY2(!finalMessage.isEmpty(),
           "Pi SDK sidecar did not publish the final assistant snapshot.");
  QCOMPARE(finalMessage.value(QStringLiteral("content")).toString(),
           QStringLiteral("hello from Pi"));
  QCOMPARE(finalMessage.value(QStringLiteral("turnId")).toString(),
           firstDelta.value(QStringLiteral("turnId")).toString());
  QCOMPARE(finalMessage.value(QStringLiteral("messageId")).toString(),
           firstDelta.value(QStringLiteral("messageId")).toString());
  const QJsonObject end = waitForEvent(events, QStringLiteral("agent_end"));
  QVERIFY(!end.isEmpty());
  QCOMPARE(end.value(QStringLiteral("turnId")).toString(),
           firstDelta.value(QStringLiteral("turnId")).toString());
  QVERIFY(lastRequest.contains("X-Kiss-Test-Key: sidecar-test-key"));
  QVERIFY(!lastRequest.toLower().contains("\nauthorization:"));

  QVERIFY(process.send({
      {QStringLiteral("type"), QStringLiteral("catalog")},
      {QStringLiteral("scope"), QStringLiteral("model")},
      {QStringLiteral("id"), QStringLiteral("catalog-after-disappear")},
      {QStringLiteral("providerId"), QStringLiteral("local-test")},
  }));
  const QJsonObject disappearedResponse =
      waitForResponse(events, QStringLiteral("catalog-after-disappear"));
  QVERIFY(disappearedResponse.value(QStringLiteral("success")).toBool());
  bool foundUnavailableModel = false;
  for (const QJsonValue &model : disappearedResponse.value(QStringLiteral("data"))
                                   .toObject()
                                   .value(QStringLiteral("models"))
                                   .toArray()) {
    if (model.toObject().value(QStringLiteral("provider")).toString() ==
            QStringLiteral("local-test") &&
        model.toObject().value(QStringLiteral("id")).toString() ==
            QStringLiteral("remote-model") &&
        model.toObject().value(QStringLiteral("availability")).toString() ==
            QStringLiteral("not_found")) {
      foundUnavailableModel = true;
      break;
    }
  }
  QVERIFY(foundUnavailableModel);

  QFile modelsFile(QDir(agentDir.path()).filePath(QStringLiteral("models.json")));
  QVERIFY(modelsFile.exists());
  QVERIFY(modelsFile.open(QIODevice::ReadOnly));
  QVERIFY(modelsFile.readAll().contains("local-test"));
  QFile stateFile(
      QDir(agentDir.path()).filePath(QStringLiteral("kiss-model-access.json")));
  QVERIFY(stateFile.exists());
  process.stop();
}

QTEST_MAIN(PiNodeSidecarTest)
#include "pi_node_sidecar_test.moc"
