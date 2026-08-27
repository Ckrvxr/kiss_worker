#include <QtTest/QtTest>

#include <algorithm>

#include <QDir>
#include <QFile>
#include <QFileInfo>
#include <QJsonArray>
#include <QJsonObject>
#include <QMetaMethod>
#include <QSet>
#include <QSignalSpy>
#include <QTemporaryDir>

#include "AgentBridge.h"

class AgentBridgeTest : public QObject {
  Q_OBJECT

 private slots:
  void opensPrivateProjectSessionAndMapsEvents();
  void opensWithoutStartupSessionEvent();
  void appliesConfiguredModelToExistingPiSession();
  void restoresPiHistoryInSessionReady();
  void mapsPiAgentErrors();
  void keepsProjectSessionIdStable();
  void rejectsUnknownSessionAndInvalidProject();
  void exposesOnlyTheBusinessSlots();
};

namespace {

QString fakePiProgram() { return qEnvironmentVariable("FAKE_PI_PROGRAM"); }

QJsonObject waitForEvent(QSignalSpy &spy, const QString &type) {
  for (int i = 0; i < 40; ++i) {
    for (const QList<QVariant> &arguments : spy) {
      const QJsonObject event = arguments.first().toJsonObject();
      if (event.value("type").toString() == type) return event;
    }
    spy.wait(100);
  }
  return {};
}

QString sessionIdFromSignal(QSignalSpy &spy) {
  if (spy.isEmpty()) return {};
  return spy.first().at(0).toString();
}

}  // namespace

void AgentBridgeTest::opensPrivateProjectSessionAndMapsEvents() {
  QTemporaryDir project;
  QTemporaryDir appData;
  QVERIFY(project.isValid());
  QVERIFY(appData.isValid());

  AgentBridge bridge(fakePiProgram(), appData.path());
  QSignalSpy ready(&bridge, &AgentBridge::sessionReady);
  QSignalSpy events(&bridge, &AgentBridge::agentEvent);
  QSignalSpy errors(&bridge, &AgentBridge::agentError);

  bridge.openProjectSession(project.path());
  QVERIFY(ready.wait(1000));
  QCOMPARE(ready.first().at(1).toString(),
           QFileInfo(project.path()).canonicalFilePath());
  QVERIFY(QDir(appData.path()).exists("pi-agent"));
  QVERIFY(QDir(appData.path()).exists("sessions"));
  const QFile::Permissions forbiddenPermissions =
      QFile::ReadGroup | QFile::WriteGroup | QFile::ExeGroup | QFile::ReadOther |
      QFile::WriteOther | QFile::ExeOther;
  QVERIFY(!(QFileInfo(appData.filePath("pi-agent")).permissions() &
            forbiddenPermissions));
  QVERIFY(!(QFileInfo(appData.filePath("sessions")).permissions() &
            forbiddenPermissions));
  QVERIFY(errors.isEmpty());

  const QString sessionId = sessionIdFromSignal(ready);
  QVERIFY(!sessionId.isEmpty());
  QVERIFY(bridge.prompt(sessionId, "hello"));

  const QJsonObject textEvent = waitForEvent(events, "text_delta");
  QCOMPARE(textEvent.value("sessionId").toString(), sessionId);
  QCOMPARE(textEvent.value("delta").toString(), QString("fake response"));
  QVERIFY(!waitForEvent(events, "agent_end").isEmpty());

  const int errorCountBeforeClose = errors.size();
  bridge.close(sessionId);
  QTest::qWait(50);
  QCOMPARE(errors.size(), errorCountBeforeClose);
}

void AgentBridgeTest::opensWithoutStartupSessionEvent() {
  QTemporaryDir project;
  QTemporaryDir appData;
  QVERIFY(project.isValid());
  QVERIFY(appData.isValid());

  PiLaunchOptions launchOptions;
  launchOptions.model = "__fake_omit_session_event__";
  AgentBridge bridge(fakePiProgram(), appData.path(), launchOptions);
  QSignalSpy ready(&bridge, &AgentBridge::sessionReady);

  bridge.openProjectSession(project.path());
  QVERIFY(ready.wait(1000));
  QVERIFY(!sessionIdFromSignal(ready).isEmpty());

  bridge.close(sessionIdFromSignal(ready));
}

void AgentBridgeTest::appliesConfiguredModelToExistingPiSession() {
  QTemporaryDir project;
  QTemporaryDir appData;
  QVERIFY(project.isValid());
  QVERIFY(appData.isValid());

  PiLaunchOptions launchOptions;
  launchOptions.provider = "openai-compatible";
  launchOptions.model = "__fake_requires_model_setup__";
  launchOptions.baseUrl = "http://127.0.0.1:8317/v1";
  launchOptions.thinkingLevel = "off";
  AgentBridge bridge(fakePiProgram(), appData.path(), launchOptions);
  QSignalSpy ready(&bridge, &AgentBridge::sessionReady);
  QSignalSpy errors(&bridge, &AgentBridge::agentError);

  bridge.openProjectSession(project.path());
  QVERIFY(ready.wait(1000));
  QVERIFY(errors.isEmpty());
  bridge.close(sessionIdFromSignal(ready));
}

void AgentBridgeTest::restoresPiHistoryInSessionReady() {
  QTemporaryDir project;
  QTemporaryDir appData;
  QVERIFY(project.isValid());
  QVERIFY(appData.isValid());

  AgentBridge bridge(fakePiProgram(), appData.path());
  QSignalSpy ready(&bridge, &AgentBridge::sessionReady);

  bridge.openProjectSession(project.path());
  QVERIFY(ready.wait(1000));

  const QJsonObject history = ready.first().at(2).toJsonObject();
  const QJsonArray messages = history.value("messages").toArray();
  QCOMPARE(messages.size(), 3);
  QCOMPARE(messages.at(0).toObject().value("role").toString(),
           QString("user"));
  QCOMPARE(messages.at(0).toObject().value("content").toString(),
           QString("历史问题"));
  QCOMPARE(messages.at(1).toObject().value("content").toString(),
           QString("历史回答"));
  const QJsonArray tools = messages.at(1).toObject().value("tools").toArray();
  QCOMPARE(tools.size(), 1);
  QCOMPARE(tools.first().toObject().value("name").toString(),
           QString("read"));
  QCOMPARE(tools.first().toObject().value("output").toString(),
           QString("历史内容"));
  QCOMPARE(messages.at(2).toObject().value("status").toString(),
           QString("error"));
  QCOMPARE(messages.at(2).toObject().value("error").toString(),
           QString("历史错误"));

  bridge.close(ready.first().at(0).toString());
}

void AgentBridgeTest::mapsPiAgentErrors() {
  QTemporaryDir project;
  QTemporaryDir appData;
  QVERIFY(project.isValid());
  QVERIFY(appData.isValid());

  AgentBridge bridge(fakePiProgram(), appData.path());
  QSignalSpy ready(&bridge, &AgentBridge::sessionReady);
  QSignalSpy events(&bridge, &AgentBridge::agentEvent);
  bridge.openProjectSession(project.path());
  QVERIFY(ready.wait(1000));

  const QString sessionId = sessionIdFromSignal(ready);
  QVERIFY(bridge.prompt(sessionId, "emit error"));
  const QJsonObject error = waitForEvent(events, "agent_error");
  QCOMPARE(error.value("code").toString(), QString("PI_AGENT_ERROR"));
  QCOMPARE(error.value("message").toString(), QString("fake model error"));
  QTest::qWait(50);
  QCOMPARE(
      std::count_if(events.cbegin(), events.cend(),
                   [](const QList<QVariant> &arguments) {
                     return arguments.first()
                                .toJsonObject()
                                .value("type")
                                .toString() == QString("agent_error");
                   }),
      1);

  bridge.close(sessionId);
}

void AgentBridgeTest::keepsProjectSessionIdStable() {
  QTemporaryDir project;
  QTemporaryDir appData;
  QVERIFY(project.isValid());
  QVERIFY(appData.isValid());

  AgentBridge bridge(fakePiProgram(), appData.path());
  QSignalSpy firstReady(&bridge, &AgentBridge::sessionReady);
  bridge.openProjectSession(project.path());
  QVERIFY(firstReady.wait(1000));
  const QString firstId = sessionIdFromSignal(firstReady);
  bridge.close(firstId);

  QSignalSpy secondReady(&bridge, &AgentBridge::sessionReady);
  bridge.openProjectSession(project.path());
  QVERIFY(secondReady.wait(1000));
  QCOMPARE(sessionIdFromSignal(secondReady), firstId);
  bridge.close(firstId);
}

void AgentBridgeTest::rejectsUnknownSessionAndInvalidProject() {
  QTemporaryDir appData;
  QVERIFY(appData.isValid());

  AgentBridge bridge(fakePiProgram(), appData.path());
  QSignalSpy errors(&bridge, &AgentBridge::agentError);

  bridge.openProjectSession("/path/does/not/exist");
  QVERIFY(!errors.isEmpty());
  QCOMPARE(errors.first().at(1).toString(), QString("INVALID_PROJECT"));

  QVERIFY(!bridge.prompt("unknown", "hello"));
  QCOMPARE(errors.size(), 2);
  QCOMPARE(errors.last().at(1).toString(), QString("UNKNOWN_SESSION"));
}

void AgentBridgeTest::exposesOnlyTheBusinessSlots() {
  const QMetaObject &metaObject = AgentBridge::staticMetaObject;
  QSet<QByteArray> publicSlots;
  for (int index = metaObject.methodOffset(); index < metaObject.methodCount();
       ++index) {
    const QMetaMethod method = metaObject.method(index);
    if (method.methodType() == QMetaMethod::Slot &&
        method.access() == QMetaMethod::Public) {
      publicSlots.insert(method.name());
    }
  }

  QCOMPARE(publicSlots,
           QSet<QByteArray>({"openProjectSession", "prompt", "abort", "close",
                             "pickProjectDirectory"}));
}

QTEST_MAIN(AgentBridgeTest)
#include "agent_bridge_test.moc"
