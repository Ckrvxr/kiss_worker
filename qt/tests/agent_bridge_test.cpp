#include <QtTest/QtTest>

#include <algorithm>
#include <utility>

#include <QDir>
#include <QFile>
#include <QFileInfo>
#include <QJsonArray>
#include <QJsonDocument>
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
  void persistsSessionIndexAcrossBridgeInstances();
  void persistsSettingsAcrossBridgeInstances();
  void rejectsCorruptSettingsWithoutOverwritingIt();
  void deletesSessionIndexAndMatchingPiHistory();
  void rejectsCorruptSessionIndexWithoutOverwritingIt();
  void opensWithoutStartupSessionEvent();
  void appliesConfiguredModelToExistingPiSession();
  void opensFreshSessionWithEmptyHistory();
  void suggestsRecentCreatedFolderAndFallsBackSafely();
  void restoresPiHistoryInSessionReady();
  void mapsPiAgentErrors();
  void switchesBetweenExplicitSessions();
  void rejectsUnknownSessionAndInvalidProject();
  void exposesOnlyTheBusinessSlots();
};

namespace {

QString piProgram() { return qEnvironmentVariable("KISS_WORKER_PI_PROGRAM"); }

KissWorkerStorage::StorageRoots testStorageRoots(
    const QTemporaryDir &configRoot, const QTemporaryDir &dataRoot) {
  return {
      QDir(configRoot.path()).filePath("ui"),
      QDir(dataRoot.path()).filePath("ui"),
      QDir(configRoot.path()).filePath("pi"),
      QDir(dataRoot.path()).filePath("pi"),
  };
}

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
  QTemporaryDir configRoot;
  QTemporaryDir dataRoot;
  QVERIFY(project.isValid());
  QVERIFY(configRoot.isValid());
  QVERIFY(dataRoot.isValid());

  AgentBridge bridge(piProgram(), testStorageRoots(configRoot, dataRoot));
  QSignalSpy ready(&bridge, &AgentBridge::sessionReady);
  QSignalSpy events(&bridge, &AgentBridge::agentEvent);
  QSignalSpy errors(&bridge, &AgentBridge::agentError);

  bridge.openSession(project.path(), "session-1");
  QVERIFY(ready.wait(1000));
  QCOMPARE(ready.first().at(1).toString(),
           QFileInfo(project.path()).canonicalFilePath());
  const auto roots = testStorageRoots(configRoot, dataRoot);
  QVERIFY(QDir(roots.uiConfigurationRoot).exists());
  QVERIFY(QDir(roots.uiDataRoot).exists());
  QVERIFY(QDir(roots.piConfigurationRoot).exists());
  QVERIFY(QDir(roots.piDataRoot).exists());
  const QFile::Permissions forbiddenPermissions =
      QFile::ReadGroup | QFile::WriteGroup | QFile::ExeGroup | QFile::ReadOther |
      QFile::WriteOther | QFile::ExeOther;
  QVERIFY(!(QFileInfo(roots.uiConfigurationRoot).permissions() &
            forbiddenPermissions));
  QVERIFY(!(QFileInfo(roots.uiDataRoot).permissions() &
            forbiddenPermissions));
  QVERIFY(!(QFileInfo(roots.piConfigurationRoot).permissions() &
            forbiddenPermissions));
  QVERIFY(!(QFileInfo(roots.piDataRoot).permissions() &
            forbiddenPermissions));
  QVERIFY(errors.isEmpty());

  const QString sessionId = sessionIdFromSignal(ready);
  QVERIFY(!sessionId.isEmpty());
  QVERIFY(bridge.prompt(sessionId, "hello"));

  const QJsonObject textEvent = waitForEvent(events, "text_delta");
  QCOMPARE(textEvent.value("sessionId").toString(), sessionId);
  QCOMPARE(textEvent.value("delta").toString(), QString("fake response"));
  QVERIFY(!textEvent.value("eventId").toString().isEmpty());
  QVERIFY(!textEvent.value("turnId").toString().isEmpty());
  QVERIFY(!textEvent.value("messageId").toString().isEmpty());
  const QJsonObject finalEvent = waitForEvent(events, "assistant_final");
  QVERIFY(!finalEvent.isEmpty());
  QCOMPARE(finalEvent.value("sessionId").toString(), sessionId);
  QCOMPARE(finalEvent.value("content").toString(), QString("fake response"));
  QCOMPARE(finalEvent.value("turnId").toString(),
           textEvent.value("turnId").toString());
  QCOMPARE(finalEvent.value("messageId").toString(),
           textEvent.value("messageId").toString());
  const QJsonObject toolEvent = waitForEvent(events, "tool_end");
  QVERIFY(!toolEvent.isEmpty());
  const QJsonDocument toolOutput = QJsonDocument::fromJson(
      toolEvent.value("output").toString().toUtf8());
  QVERIFY(!toolOutput.isNull());
  const QJsonObject toolResult = toolOutput.object();
  QCOMPARE(toolResult.value("content").toArray().first().toObject()
               .value("text")
               .toString(),
           QString("工具结果"));
  QCOMPARE(toolResult.value("details").toObject().value("diff").toString(),
           QString("-旧内容\n+新内容"));
  QCOMPARE(toolResult.value("details").toObject().value("patch").toString(),
           QString("完整 patch"));
  const QJsonObject endEvent = waitForEvent(events, "agent_end");
  QVERIFY(!endEvent.isEmpty());
  QCOMPARE(endEvent.value("turnId").toString(),
           textEvent.value("turnId").toString());
  QVERIFY(!endEvent.value("eventId").toString().isEmpty());

  const int errorCountBeforeClose = errors.size();
  bridge.close(sessionId);
  QTest::qWait(50);
  QCOMPARE(errors.size(), errorCountBeforeClose);
}

void AgentBridgeTest::persistsSessionIndexAcrossBridgeInstances() {
  QTemporaryDir configRoot;
  QTemporaryDir dataRoot;
  QTemporaryDir project;
  QVERIFY(configRoot.isValid());
  QVERIFY(dataRoot.isValid());
  QVERIFY(project.isValid());

  AgentBridge firstBridge(piProgram(),
                          testStorageRoots(configRoot, dataRoot));
  const QJsonObject initiallyEmpty = firstBridge.listSessions();
  QVERIFY(initiallyEmpty.value("ok").toBool());
  QCOMPARE(initiallyEmpty.value("sessions").toArray().size(), 0);

  QVERIFY(firstBridge.saveSession("session-1", "真实会话", "检查项目",
                                  project.path()));
  const auto roots = testStorageRoots(configRoot, dataRoot);
  const QString sessionIndexPath =
      QDir(roots.uiDataRoot).filePath(QStringLiteral("tasks.jsonc"));
  QFile sessionIndex(sessionIndexPath);
  QVERIFY(sessionIndex.open(QIODevice::ReadOnly));
  QVERIFY(sessionIndex.readAll().startsWith("// Kiss Worker JSONC"));
  QVERIFY(!QFileInfo(QDir(dataRoot.path()).filePath("tasks.json")).exists());
  const QJsonObject saved = firstBridge.listSessions();
  QVERIFY(saved.value("ok").toBool());
  QCOMPARE(saved.value("sessions").toArray().size(), 1);
  QCOMPARE(saved.value("sessions").toArray().first().toObject().value("title"),
           QJsonValue("真实会话"));

  AgentBridge reopenedBridge(piProgram(),
                             testStorageRoots(configRoot, dataRoot));
  const QJsonObject reopened = reopenedBridge.listSessions();
  QVERIFY(reopened.value("ok").toBool());
  QCOMPARE(reopened.value("sessions").toArray().size(), 1);
  QCOMPARE(reopened.value("sessions").toArray().first().toObject().value("id"),
           QJsonValue("session-1"));
}

void AgentBridgeTest::persistsSettingsAcrossBridgeInstances() {
  QTemporaryDir configRoot;
  QTemporaryDir dataRoot;
  QVERIFY(configRoot.isValid());
  QVERIFY(dataRoot.isValid());

  const auto roots = testStorageRoots(configRoot, dataRoot);
  AgentBridge firstBridge(piProgram(), roots);
  const QJsonObject initiallyEmpty = firstBridge.loadSettings();
  QVERIFY(initiallyEmpty.value("ok").toBool());
  QCOMPARE(initiallyEmpty.value("settings").toObject().size(), 0);

  const QJsonObject settings{{"language", "zh-CN"},
                              {"show-tips", false},
                              {"theme", "奶油绿"}};
  QVERIFY(firstBridge.saveSettings(settings));

  const QString settingsPath =
      QDir(roots.uiConfigurationRoot).filePath(QStringLiteral("settings.jsonc"));
  QFile file(settingsPath);
  QVERIFY(file.open(QIODevice::ReadOnly));
  QVERIFY(file.readAll().startsWith("// Kiss Worker JSONC"));

  AgentBridge reopenedBridge(piProgram(), roots);
  const QJsonObject reopened = reopenedBridge.loadSettings();
  QVERIFY(reopened.value("ok").toBool());
  QCOMPARE(reopened.value("settings").toObject(), settings);
  QVERIFY(!reopenedBridge.saveSettings(
      QJsonObject{{"unexpected", QJsonObject{{"secret", "value"}}}}));
}

void AgentBridgeTest::rejectsCorruptSettingsWithoutOverwritingIt() {
  QTemporaryDir configRoot;
  QTemporaryDir dataRoot;
  QVERIFY(configRoot.isValid());
  QVERIFY(dataRoot.isValid());

  const auto roots = testStorageRoots(configRoot, dataRoot);
  const QString settingsPath =
      QDir(roots.uiConfigurationRoot).filePath(QStringLiteral("settings.jsonc"));
  QVERIFY(QDir().mkpath(QFileInfo(settingsPath).absolutePath()));
  const QByteArray corruptContents = "{not valid json";
  QFile file(settingsPath);
  QVERIFY(file.open(QIODevice::WriteOnly));
  QCOMPARE(file.write(corruptContents), corruptContents.size());
  file.close();

  AgentBridge bridge(piProgram(), roots);
  const QJsonObject loaded = bridge.loadSettings();
  QVERIFY(!loaded.value("ok").toBool());
  QVERIFY(!bridge.saveSettings(QJsonObject{{"show-tips", true}}));

  QFile unchanged(settingsPath);
  QVERIFY(unchanged.open(QIODevice::ReadOnly));
  QCOMPARE(unchanged.readAll(), corruptContents);
}

void AgentBridgeTest::deletesSessionIndexAndMatchingPiHistory() {
  QTemporaryDir configRoot;
  QTemporaryDir dataRoot;
  QTemporaryDir project;
  QVERIFY(configRoot.isValid());
  QVERIFY(dataRoot.isValid());
  QVERIFY(project.isValid());

  const auto roots = testStorageRoots(configRoot, dataRoot);
  AgentBridge bridge(piProgram(), roots);
  QVERIFY(bridge.saveSession("session-delete", "待删除", "删除测试",
                             project.path()));

  const QString targetPath =
      QDir(roots.piDataRoot).filePath(QStringLiteral("session-delete.jsonl"));
  const QString decoyPath =
      QDir(roots.piDataRoot).filePath(QStringLiteral("session-keep.jsonl"));
  QVERIFY(QDir().mkpath(roots.piDataRoot));
  for (const auto &entry : {
           std::pair<QString, QString>{targetPath, "session-delete"},
           std::pair<QString, QString>{decoyPath, "session-keep"}}) {
    QFile file(entry.first);
    QVERIFY(file.open(QIODevice::WriteOnly));
    const QJsonObject header{{QStringLiteral("type"), QStringLiteral("session")},
                             {QStringLiteral("version"), 3},
                             {QStringLiteral("id"), entry.second},
                             {QStringLiteral("cwd"), project.path()}};
    QVERIFY(file.write(QJsonDocument(header).toJson(QJsonDocument::Compact)) >
            0);
    QVERIFY(file.write("\n{\"type\":\"message\"}\n") > 0);
  }

  QSignalSpy ready(&bridge, &AgentBridge::sessionReady);
  QSignalSpy closed(&bridge, &AgentBridge::sessionClosed);
  bridge.openSession(project.path(), "session-delete");
  QVERIFY(ready.wait(1000));

  QVERIFY(bridge.deleteSession("session-delete"));
  QCOMPARE(closed.size(), 1);
  QCOMPARE(closed.first().at(0).toString(), QString("session-delete"));
  QVERIFY(!QFileInfo::exists(targetPath));
  QVERIFY(QFileInfo::exists(decoyPath));

  const QJsonObject sessions = bridge.listSessions();
  QVERIFY(sessions.value("ok").toBool());
  QCOMPARE(sessions.value("sessions").toArray().size(), 0);
}

void AgentBridgeTest::rejectsCorruptSessionIndexWithoutOverwritingIt() {
  QTemporaryDir configRoot;
  QTemporaryDir dataRoot;
  QTemporaryDir project;
  QVERIFY(configRoot.isValid());
  QVERIFY(dataRoot.isValid());
  QVERIFY(project.isValid());

  const QString sessionIndexPath =
      QDir(dataRoot.path()).filePath(QStringLiteral("ui/tasks.jsonc"));
  QVERIFY(QDir().mkpath(QFileInfo(sessionIndexPath).absolutePath()));
  const QByteArray corruptContents = "{not valid json";
  QFile sessionIndex(sessionIndexPath);
  QVERIFY(sessionIndex.open(QIODevice::WriteOnly));
  QCOMPARE(sessionIndex.write(corruptContents), corruptContents.size());
  sessionIndex.close();

  AgentBridge bridge(piProgram(), testStorageRoots(configRoot, dataRoot));
  const QJsonObject loaded = bridge.listSessions();
  QVERIFY(!loaded.value("ok").toBool());
  QVERIFY(!loaded.value("error").toString().isEmpty());
  QCOMPARE(bridge.suggestNewSessionFolder(),
           QDir(QDir::homePath()).filePath("Documents/KissWorker"));
  QVERIFY(!bridge.saveSession("session-1", "新会话", "不要覆盖损坏文件",
                              project.path()));

  QFile unchanged(sessionIndexPath);
  QVERIFY(unchanged.open(QIODevice::ReadOnly));
  QCOMPARE(unchanged.readAll(), corruptContents);
}

void AgentBridgeTest::opensWithoutStartupSessionEvent() {
  QTemporaryDir project;
  QTemporaryDir configRoot;
  QTemporaryDir dataRoot;
  QVERIFY(project.isValid());
  QVERIFY(configRoot.isValid());
  QVERIFY(dataRoot.isValid());

  PiLaunchOptions launchOptions;
  launchOptions.model = "__fake_omit_session_event__";
  AgentBridge bridge(piProgram(), testStorageRoots(configRoot, dataRoot),
                     launchOptions);
  QSignalSpy ready(&bridge, &AgentBridge::sessionReady);

  bridge.openSession(project.path(), "session-omit-event");
  QVERIFY(ready.wait(1000));
  QVERIFY(!sessionIdFromSignal(ready).isEmpty());

  bridge.close(sessionIdFromSignal(ready));
}

void AgentBridgeTest::appliesConfiguredModelToExistingPiSession() {
  QTemporaryDir project;
  QTemporaryDir configRoot;
  QTemporaryDir dataRoot;
  QVERIFY(project.isValid());
  QVERIFY(configRoot.isValid());
  QVERIFY(dataRoot.isValid());

  PiLaunchOptions launchOptions;
  launchOptions.provider = "openai-compatible";
  launchOptions.model = "__fake_requires_model_setup__";
  launchOptions.thinkingLevel = "off";
  AgentBridge bridge(piProgram(), testStorageRoots(configRoot, dataRoot),
                     launchOptions);
  QSignalSpy ready(&bridge, &AgentBridge::sessionReady);
  QSignalSpy errors(&bridge, &AgentBridge::agentError);

  bridge.openSession(project.path(), "session-config");
  QVERIFY(ready.wait(1000));
  QVERIFY(errors.isEmpty());
  bridge.close(sessionIdFromSignal(ready));
}

void AgentBridgeTest::opensFreshSessionWithEmptyHistory() {
  QTemporaryDir project;
  QTemporaryDir configRoot;
  QTemporaryDir dataRoot;
  QVERIFY(project.isValid());
  QVERIFY(configRoot.isValid());
  QVERIFY(dataRoot.isValid());

  AgentBridge bridge(piProgram(), testStorageRoots(configRoot, dataRoot));
  QSignalSpy ready(&bridge, &AgentBridge::sessionReady);

  bridge.openSession(project.path(), "session-new");
  QVERIFY(ready.wait(1000));

  const QJsonObject history = ready.first().at(2).toJsonObject();
  QCOMPARE(history.value("messages").toArray().size(), 0);

  bridge.close(ready.first().at(0).toString());
}

void AgentBridgeTest::suggestsRecentCreatedFolderAndFallsBackSafely() {
  QTemporaryDir configRoot;
  QTemporaryDir dataRoot;
  QTemporaryDir projectRoot;
  QVERIFY(configRoot.isValid());
  QVERIFY(dataRoot.isValid());
  QVERIFY(projectRoot.isValid());

  const QString firstProject = QDir(projectRoot.path()).filePath("first");
  const QString secondProject = QDir(projectRoot.path()).filePath("second");
  QVERIFY(QDir().mkpath(firstProject));
  QVERIFY(QDir().mkpath(secondProject));

  AgentBridge bridge(piProgram(), testStorageRoots(configRoot, dataRoot));
  QVERIFY(bridge.saveSession("first", "第一个", "首个任务", firstProject));
  QCOMPARE(bridge.suggestNewSessionFolder(),
           QFileInfo(firstProject).canonicalFilePath());

  QVERIFY(bridge.saveSession("second", "第二个", "第二个任务", secondProject));
  QCOMPARE(bridge.suggestNewSessionFolder(),
           QFileInfo(secondProject).canonicalFilePath());

  QVERIFY(QDir(secondProject).removeRecursively());
  QCOMPARE(bridge.suggestNewSessionFolder(),
           QFileInfo(firstProject).canonicalFilePath());

  QVERIFY(QDir(firstProject).removeRecursively());
  QCOMPARE(bridge.suggestNewSessionFolder(),
           QDir(QDir::homePath()).filePath("Documents/KissWorker"));
}

void AgentBridgeTest::restoresPiHistoryInSessionReady() {
  QTemporaryDir project;
  QTemporaryDir configRoot;
  QTemporaryDir dataRoot;
  QVERIFY(project.isValid());
  QVERIFY(configRoot.isValid());
  QVERIFY(dataRoot.isValid());

  AgentBridge bridge(piProgram(), testStorageRoots(configRoot, dataRoot));
  QSignalSpy ready(&bridge, &AgentBridge::sessionReady);

  bridge.openSession(project.path(), "session-history");
  QVERIFY(ready.wait(1000));

  const QJsonObject history = ready.first().at(2).toJsonObject();
  const QJsonArray messages = history.value("messages").toArray();
  QCOMPARE(messages.size(), 3);
  QCOMPARE(messages.at(0).toObject().value("role").toString(),
           QString("user"));
  QCOMPARE(messages.at(0).toObject().value("content").toString(),
           QString("历史问题"));
  QCOMPARE(messages.at(0).toObject().value("createdAt").toString(),
           QString("2026-08-29T15:18:00.000Z"));
  QCOMPARE(messages.at(1).toObject().value("content").toString(),
           QString("历史回答"));
  QCOMPARE(messages.at(1).toObject().value("createdAt").toString(),
           QString("2026-08-29T15:19:00.000Z"));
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
  QTemporaryDir configRoot;
  QTemporaryDir dataRoot;
  QVERIFY(project.isValid());
  QVERIFY(configRoot.isValid());
  QVERIFY(dataRoot.isValid());

  AgentBridge bridge(piProgram(), testStorageRoots(configRoot, dataRoot));
  QSignalSpy ready(&bridge, &AgentBridge::sessionReady);
  QSignalSpy events(&bridge, &AgentBridge::agentEvent);
  bridge.openSession(project.path(), "session-errors");
  QVERIFY(ready.wait(1000));

  const QString sessionId = sessionIdFromSignal(ready);
  QVERIFY(bridge.prompt(sessionId, "emit error"));
  const QJsonObject error = waitForEvent(events, "agent_error");
  QCOMPARE(error.value("code").toString(), QString("PI_AGENT_ERROR"));
  QCOMPARE(error.value("message").toString(), QString("fake model error"));
  QVERIFY(!error.value("eventId").toString().isEmpty());
  QVERIFY(!error.value("turnId").toString().isEmpty());
  QVERIFY(!error.value("messageId").toString().isEmpty());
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

void AgentBridgeTest::switchesBetweenExplicitSessions() {
  QTemporaryDir project;
  QTemporaryDir configRoot;
  QTemporaryDir dataRoot;
  QVERIFY(project.isValid());
  QVERIFY(configRoot.isValid());
  QVERIFY(dataRoot.isValid());

  AgentBridge bridge(piProgram(), testStorageRoots(configRoot, dataRoot));
  QSignalSpy firstReady(&bridge, &AgentBridge::sessionReady);
  QSignalSpy closed(&bridge, &AgentBridge::sessionClosed);
  bridge.openSession(project.path(), "session-first");
  QVERIFY(firstReady.wait(1000));
  const QString firstId = sessionIdFromSignal(firstReady);

  QSignalSpy secondReady(&bridge, &AgentBridge::sessionReady);
  bridge.openSession(project.path(), "session-second");
  QVERIFY(secondReady.wait(1000));
  QCOMPARE(firstId, QString("session-first"));
  QCOMPARE(sessionIdFromSignal(secondReady), QString("session-second"));
  QCOMPARE(closed.size(), 1);
  QCOMPARE(closed.first().at(0).toString(), firstId);
  bridge.close("session-second");
}

void AgentBridgeTest::rejectsUnknownSessionAndInvalidProject() {
  QTemporaryDir configRoot;
  QTemporaryDir dataRoot;
  QVERIFY(configRoot.isValid());
  QVERIFY(dataRoot.isValid());

  AgentBridge bridge(piProgram(), testStorageRoots(configRoot, dataRoot));
  QSignalSpy errors(&bridge, &AgentBridge::agentError);

  bridge.openSession("/path/does/not/exist", "session-invalid-project");
  QVERIFY(!errors.isEmpty());
  QCOMPARE(errors.first().at(1).toString(), QString("INVALID_PROJECT"));

  QVERIFY(!bridge.prompt("unknown", "hello"));
  QCOMPARE(errors.size(), 2);
  QCOMPARE(errors.last().at(1).toString(), QString("UNKNOWN_SESSION"));

  QVERIFY(!bridge.deleteSession("../escape"));
  QCOMPARE(errors.size(), 3);
  QCOMPARE(errors.last().at(1).toString(), QString("INVALID_SESSION"));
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
           QSet<QByteArray>({"listSessions", "saveSession", "openSession",
                             "openSessionWithModel", "deleteSession", "prompt",
                             "loadSettings", "saveSettings",
                             "setModel", "setThinkingLevel", "abort", "close",
                             "pickProjectDirectory", "suggestNewSessionFolder",
                             "getModelCatalog", "setProviderApiKey",
                             "addBuiltinProvider",
                             "loginProvider", "logoutProvider",
                             "saveCustomProvider", "deleteCustomProvider",
                             "setProviderEnabled", "setProviderOrder",
                             "saveModel",
                             "setModelEnabled"}));
}

QTEST_MAIN(AgentBridgeTest)
#include "agent_bridge_test.moc"
