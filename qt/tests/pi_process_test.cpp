#include <QtTest/QtTest>

#include <QJsonObject>
#include <QJsonDocument>
#include <QFile>
#include <QSignalSpy>
#include <QTemporaryDir>

#include "PiProcess.h"

class PiProcessTest : public QObject {
  Q_OBJECT

 private slots:
  void startsWithPrivateDirectoriesAndProjectCwd();
  void startsWithConfiguredOpenRouterModelAndKeepsKeyOutOfArgs();
  void writesOpenAiCompatibleModelConfigAndThinkingLevel();
  void preservesConfiguredApiKeyWhenLaunchKeyIsAbsent();
  void sendsPromptAsJsonlAndReceivesEvents();
  void rejectsInvalidStartupDirectories();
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

}  // namespace

void PiProcessTest::startsWithPrivateDirectoriesAndProjectCwd() {
  QTemporaryDir project;
  QTemporaryDir agentDir;
  QTemporaryDir sessionDir;
  QVERIFY(project.isValid());
  QVERIFY(agentDir.isValid());
  QVERIFY(sessionDir.isValid());

  PiProcess process;
  QSignalSpy events(&process, &PiProcess::jsonObjectReceived);
  QSignalSpy errors(&process, &PiProcess::processError);
  QVERIFY(process.start(fakePiProgram(), project.path(), agentDir.path(),
                        sessionDir.path(), nullptr, "project-session-1"));

  const QJsonObject session = waitForEvent(events, "session");
  QCOMPARE(session.value("cwd").toString(),
           QFileInfo(project.path()).canonicalFilePath());
  QCOMPARE(session.value("home").toString(),
           QFileInfo(agentDir.path()).canonicalFilePath());
  QCOMPARE(session.value("agentDir").toString(),
           QFileInfo(agentDir.path()).canonicalFilePath());
  QCOMPARE(session.value("sessionDir").toString(),
           QFileInfo(sessionDir.path()).canonicalFilePath());
  QCOMPARE(session.value("sessionId").toString(),
           QString("project-session-1"));
  QVERIFY(errors.isEmpty());

  process.stop();
}

void PiProcessTest::startsWithConfiguredOpenRouterModelAndKeepsKeyOutOfArgs() {
  QTemporaryDir project;
  QTemporaryDir agentDir;
  QTemporaryDir sessionDir;
  QVERIFY(project.isValid());
  QVERIFY(agentDir.isValid());
  QVERIFY(sessionDir.isValid());

  PiLaunchOptions options;
  options.provider = "openrouter";
  options.model = "openrouter/free";
  options.apiKey = "test-key-that-must-not-become-a-cli-argument";

  PiProcess process;
  QSignalSpy events(&process, &PiProcess::jsonObjectReceived);
  QVERIFY(process.start(fakePiProgram(), project.path(), agentDir.path(),
                        sessionDir.path(), nullptr, "project-session-2",
                        options));

  const QJsonObject session = waitForEvent(events, "session");
  QCOMPARE(session.value("provider").toString(), QString("openrouter"));
  QCOMPARE(session.value("model").toString(), QString("openrouter/free"));
  QVERIFY(session.value("openrouterApiKeyPresent").toBool());
  QVERIFY(!session.value("arguments").toArray().contains(options.apiKey));

  process.stop();
}

void PiProcessTest::writesOpenAiCompatibleModelConfigAndThinkingLevel() {
  QTemporaryDir project;
  QTemporaryDir agentDir;
  QTemporaryDir sessionDir;
  QVERIFY(project.isValid());
  QVERIFY(agentDir.isValid());
  QVERIFY(sessionDir.isValid());

  PiLaunchOptions options;
  options.provider = "openai-compatible";
  options.model = "gpt-5.6-luna";
  options.apiKey = "test-local-key";
  options.baseUrl = "http://127.0.0.1:8317/v1";
  options.thinkingLevel = "minimal";

  PiProcess process;
  QSignalSpy events(&process, &PiProcess::jsonObjectReceived);
  QVERIFY(process.start(fakePiProgram(), project.path(), agentDir.path(),
                        sessionDir.path(), nullptr, "project-session-local",
                        options));

  const QString configPath =
      QDir(agentDir.path()).filePath(QStringLiteral("models.json"));
  QFile configFile(configPath);
  QVERIFY(configFile.open(QIODevice::ReadOnly));
  const QByteArray configContents = configFile.readAll();
  const QJsonObject config = QJsonDocument::fromJson(configContents).object();
  const QJsonObject provider =
      config.value("providers").toObject().value("openai-compatible").toObject();
  QCOMPARE(provider.value("baseUrl").toString(), options.baseUrl);
  QCOMPARE(provider.value("api").toString(), QString("openai-responses"));
  QCOMPARE(provider.value("apiKey").toString(),
           QString("$KISS_WORKER_PI_API_KEY"));
  const QJsonObject model = provider.value("models").toArray().first().toObject();
  QCOMPARE(model.value("id").toString(), options.model);
  QCOMPARE(model.value("api").toString(), QString("openai-responses"));
  QCOMPARE(model.value("thinkingLevelMap").toObject().value("minimal").toString(),
           QString("minimal"));
  QVERIFY(!configContents.contains(options.apiKey.toUtf8()));

  const QJsonObject session = waitForEvent(events, "session");
  QCOMPARE(session.value("thinking").toString(), options.thinkingLevel);
  QVERIFY(!session.value("arguments").toArray().contains(options.apiKey));
  process.stop();
}

void PiProcessTest::preservesConfiguredApiKeyWhenLaunchKeyIsAbsent() {
  QTemporaryDir project;
  QTemporaryDir agentDir;
  QTemporaryDir sessionDir;
  QVERIFY(project.isValid());
  QVERIFY(agentDir.isValid());
  QVERIFY(sessionDir.isValid());

  const QString configPath =
      QDir(agentDir.path()).filePath(QStringLiteral("models.json"));
  const QJsonObject existingConfig{
      {"providers",
       QJsonObject{
           {"openai-compatible",
            QJsonObject{{"apiKey", "persisted-local-key"},
                        {"baseUrl", "http://127.0.0.1:8317/v1"},
                        {"api", "openai-responses"},
                        {"models", QJsonArray{}}}}}}};
  QFile configFile(configPath);
  QVERIFY(configFile.open(QIODevice::WriteOnly));
  const QByteArray existingContents =
      QJsonDocument(existingConfig).toJson(QJsonDocument::Compact);
  QCOMPARE(configFile.write(existingContents), existingContents.size());
  configFile.close();

  PiLaunchOptions options;
  options.provider = "openai-compatible";
  options.model = "gpt-5.6-luna";
  options.baseUrl = "http://127.0.0.1:8317/v1";

  PiProcess process;
  QSignalSpy events(&process, &PiProcess::jsonObjectReceived);
  QVERIFY(process.start(fakePiProgram(), project.path(), agentDir.path(),
                        sessionDir.path(), nullptr,
                        "project-session-persisted-key", options));

  QVERIFY(configFile.open(QIODevice::ReadOnly));
  const QJsonObject config =
      QJsonDocument::fromJson(configFile.readAll()).object();
  const QJsonObject provider =
      config.value("providers")
          .toObject()
          .value("openai-compatible")
          .toObject();
  QCOMPARE(provider.value("apiKey").toString(),
           QString("persisted-local-key"));
  const QJsonObject session = waitForEvent(events, "session");
  QVERIFY(session.value("kissWorkerApiKeyPresent").toBool());

  process.stop();
}

void PiProcessTest::sendsPromptAsJsonlAndReceivesEvents() {
  QTemporaryDir project;
  QTemporaryDir agentDir;
  QTemporaryDir sessionDir;
  QVERIFY(project.isValid());
  QVERIFY(agentDir.isValid());
  QVERIFY(sessionDir.isValid());

  PiProcess process;
  QSignalSpy events(&process, &PiProcess::jsonObjectReceived);
  QVERIFY(process.start(fakePiProgram(), project.path(), agentDir.path(),
                        sessionDir.path()));
  QVERIFY(!waitForEvent(events, "session").isEmpty());

  QVERIFY(process.prompt("do not use shell interpolation"));
  QVERIFY(!waitForEvent(events, "agent_start").isEmpty());
  const QJsonObject update = waitForEvent(events, "message_update");
  QCOMPARE(update.value("assistantMessageEvent")
               .toObject()
               .value("delta")
               .toString(),
           QString("fake response"));
  QVERIFY(!waitForEvent(events, "agent_end").isEmpty());

  process.stop();
}

void PiProcessTest::rejectsInvalidStartupDirectories() {
  QTemporaryDir agentDir;
  QTemporaryDir sessionDir;
  QVERIFY(agentDir.isValid());
  QVERIFY(sessionDir.isValid());

  PiProcess process;
  QString error;
  QVERIFY(!process.start(fakePiProgram(), "/path/does/not/exist",
                         agentDir.path(), sessionDir.path(), &error));
  QVERIFY(!error.isEmpty());
  QVERIFY(!process.isRunning());
}

QTEST_MAIN(PiProcessTest)
#include "pi_process_test.moc"
