#include <QApplication>
#include <QCoreApplication>
#include <QDir>
#include <QFile>
#include <QFileInfo>
#include <QStandardPaths>
#include <QUrl>
#include <QWebChannel>
#include <QWebEnginePage>
#include <QWebEngineScript>
#include <QWebEngineScriptCollection>
#include <QWebEngineView>

#include "AgentBridge.h"
#include "StoragePaths.h"

namespace {

QString configuredOrDefault(const char *name, const QString &fallback) {
  const QString configured = qEnvironmentVariable(name);
  return configured.isEmpty() ? fallback : configured;
}

QString resolvePiProgram() {
  const QString configured = qEnvironmentVariable("KISS_WORKER_PI_PROGRAM");
  if (!configured.isEmpty()) return configured;

  // Source checkouts carry the tested Pi runtime in pi/pi. Prefer it over a
  // different globally installed version when running the checkout build.
  const QString bundled = QDir(QCoreApplication::applicationDirPath())
                              .filePath(QStringLiteral("../../pi/pi"));
  const QFileInfo bundledInfo(bundled);
  if (bundledInfo.isFile() && bundledInfo.isExecutable()) {
    return bundledInfo.canonicalFilePath();
  }

  // Installed development environments commonly expose the real Pi CLI on
  // PATH. This path is never a test fixture unless the user explicitly puts
  // one there.
  return QStandardPaths::findExecutable(QStringLiteral("pi"));
}

QString uiUrl() {
  const QString configured = qEnvironmentVariable("KISS_WORKER_UI_URL");
  return configured.isEmpty() ? QStringLiteral("http://127.0.0.1:4173")
                              : configured;
}

bool installWebChannelClient(QWebEnginePage *page) {
  QFile file(QStringLiteral(":/qtwebchannel/qwebchannel.js"));
  if (!file.open(QIODevice::ReadOnly)) return false;

  QWebEngineScript script;
  script.setName(QStringLiteral("qt-web-channel-client"));
  script.setInjectionPoint(QWebEngineScript::DocumentCreation);
  script.setWorldId(QWebEngineScript::MainWorld);
  script.setRunsOnSubFrames(false);
  script.setSourceCode(QString::fromUtf8(file.readAll()));
  page->scripts().insert(script);
  return true;
}

}  // namespace

int main(int argc, char *argv[]) {
  QApplication app(argc, argv);
  QCoreApplication::setOrganizationName(QStringLiteral("Kiss Worker"));
  QCoreApplication::setApplicationName(QStringLiteral("Kiss Worker"));

  const QString piProgram = resolvePiProgram();
  if (piProgram.isEmpty()) {
    qCritical("Cannot find the real Pi executable. Install pi or set "
              "KISS_WORKER_PI_PROGRAM to an absolute executable path.");
    return 2;
  }
  qInfo("Using Pi executable: %s", qPrintable(piProgram));

  const QString homePath = QDir::homePath();
  const KissWorkerStorage::StorageRoots storageRoots =
      KissWorkerStorage::roots(homePath);
  QString storageError;
  if (!KissWorkerStorage::migrateLegacyStorage(homePath, storageRoots,
                                               &storageError)) {
    qCritical("Kiss Worker private storage roots are unavailable: %s",
              qPrintable(storageError));
    return 3;
  }

  PiLaunchOptions piLaunchOptions;
  piLaunchOptions.provider = configuredOrDefault(
      "KISS_WORKER_PI_PROVIDER", QStringLiteral("openai-compatible"));
  piLaunchOptions.model = configuredOrDefault("KISS_WORKER_PI_MODEL",
                                             QStringLiteral("gpt-5.6-luna"));
  piLaunchOptions.baseUrl = configuredOrDefault(
      "KISS_WORKER_PI_BASE_URL", QStringLiteral("http://127.0.0.1:8317/v1"));
  piLaunchOptions.thinkingLevel = configuredOrDefault(
      "KISS_WORKER_PI_THINKING_LEVEL", QStringLiteral("low"));
  piLaunchOptions.apiKey = qEnvironmentVariable("KISS_WORKER_PI_API_KEY");
  if (piLaunchOptions.apiKey.isEmpty()) {
    piLaunchOptions.apiKey = qEnvironmentVariable("OPENAI_API_KEY");
  }
  if (piLaunchOptions.apiKey.isEmpty()) {
    piLaunchOptions.apiKey = qEnvironmentVariable("OPENROUTER_API_KEY");
  }

  QWebEngineView view;
  if (!installWebChannelClient(view.page())) {
    qCritical("Qt WebChannel client resource is unavailable");
    return 4;
  }

  AgentBridge agentBridge(piProgram, storageRoots,
                          piLaunchOptions, &view);
  QWebChannel channel(&view);
  channel.registerObject(QStringLiteral("agentBridge"), &agentBridge);
  view.page()->setWebChannel(&channel);
  view.setWindowTitle(QStringLiteral("Kiss Worker"));
  view.setMinimumSize(400, 400);
  view.resize(1280, 860);
  const QUrl applicationUrl(uiUrl());
  const bool localDevelopmentUrl =
      applicationUrl.scheme() == QStringLiteral("http") &&
      (applicationUrl.host() == QStringLiteral("127.0.0.1") ||
       applicationUrl.host() == QStringLiteral("localhost"));
  const bool localBundleUrl = applicationUrl.scheme() == QStringLiteral("file") ||
                              applicationUrl.scheme() == QStringLiteral("qrc");
  if (!localDevelopmentUrl && !localBundleUrl) {
    qCritical("Kiss Worker UI URL must be local");
    return 5;
  }
  view.load(applicationUrl);
  view.show();

  return app.exec();
}
