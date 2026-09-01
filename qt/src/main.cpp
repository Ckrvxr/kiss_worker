#include <QApplication>
#include <QCloseEvent>
#include <QCoreApplication>
#include <QDir>
#include <QFile>
#include <QFileInfo>
#include <QIcon>
#include <QMenu>
#include <QMessageBox>
#include <QStandardPaths>
#include <QStyle>
#include <QSystemTrayIcon>
#include <QUrl>
#include <QWebChannel>
#include <QWebEnginePage>
#include <QWebEngineScript>
#include <QWebEngineScriptCollection>
#include <QWebEngineView>

#include "NativeShell.h"
#include "NodeProcessManager.h"

namespace {

QString resolveNodeProgram() {
  const QString configured = qEnvironmentVariable("KISS_WORKER_NODE_PROGRAM");
  if (!configured.isEmpty()) return configured;
  return QStandardPaths::findExecutable(QStringLiteral("node"));
}

QString resolveServerScript() {
  const QString configured = qEnvironmentVariable("KISS_WORKER_SERVER_SCRIPT");
  if (!configured.isEmpty()) return configured;

  const QString candidate =
      QDir(QCoreApplication::applicationDirPath())
          .filePath(QStringLiteral("../../server/dist/main.js"));
  if (QFileInfo::exists(candidate)) {
    return QFileInfo(candidate).canonicalFilePath();
  }
  return QDir(QDir::currentPath()).filePath(QStringLiteral("server/dist/main.js"));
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

class MainWindow : public QWebEngineView {
 public:
  explicit MainWindow(QWidget *parent = nullptr) : QWebEngineView(parent) {}

  void setExplicitQuit(bool quit) { m_explicitQuit = quit; }
  void setWindowStateSaver(NativeShell *shell) { m_windowStateSaver = shell; }

 protected:
  void closeEvent(QCloseEvent *event) override {
    if (m_windowStateSaver) m_windowStateSaver->saveWindowState();
    if (!m_explicitQuit) {
      event->ignore();
      hide();
    } else {
      event->accept();
    }
  }

 private:
  bool m_explicitQuit = false;
  NativeShell *m_windowStateSaver = nullptr;
};

}  // namespace

int main(int argc, char *argv[]) {
  QApplication app(argc, argv);
  app.setQuitOnLastWindowClosed(false);
  QCoreApplication::setOrganizationName(QStringLiteral("Kiss Worker"));
  QCoreApplication::setApplicationName(QStringLiteral("Kiss Worker"));

  const QString nodeProgram = resolveNodeProgram();
  if (nodeProgram.isEmpty()) {
    QMessageBox::critical(
        nullptr, QStringLiteral("Kiss Worker 启动失败"),
        QStringLiteral("找不到 Node.js 可执行文件。请确保系统已安装 Node >= 24。"));
    return 1;
  }

  const QString serverScript = resolveServerScript();
  const bool launchInBackground = app.arguments().contains(
      QStringLiteral("--background"));

  MainWindow view;
  NativeShell nativeShell(QString(), &view);
  nativeShell.setStartInBackground(launchInBackground);
  nativeShell.configureWindowChrome();
  view.setWindowTitle(QStringLiteral("Kiss Worker"));
  view.setMinimumSize(400, 400);
  view.resize(1280, 860);

  if (!installWebChannelClient(view.page())) {
    qCritical("Qt WebChannel client resource is unavailable");
    return 2;
  }

  view.setWindowStateSaver(&nativeShell);
  QObject::connect(&app, &QCoreApplication::aboutToQuit, [&nativeShell]() {
    nativeShell.saveWindowState();
  });
  QWebChannel channel(&view);
  channel.registerObject(QStringLiteral("nativeShell"), &nativeShell);
  view.page()->setWebChannel(&channel);
  QObject::connect(&view, &QWebEngineView::loadFinished,
                   [&view, &nativeShell, launchInBackground](bool) {
                     if (!launchInBackground) view.show();
                     nativeShell.configureWindowChrome();
                   });

  NodeProcessManager nodeManager(nodeProgram, serverScript);

  // System Tray Setup
  QSystemTrayIcon trayIcon(QApplication::style()->standardIcon(QStyle::SP_ComputerIcon), &view);
  QMenu trayMenu;
  QAction *showAction = trayMenu.addAction(QStringLiteral("打开 Kiss Worker"));
  QAction *statusAction = trayMenu.addAction(QStringLiteral("Node Core 启动中"));
  statusAction->setEnabled(false);
  QAction *quitAction = trayMenu.addAction(QStringLiteral("退出"));
  trayIcon.setContextMenu(&trayMenu);

  QObject::connect(&nativeShell, &NativeShell::trayVisibleChanged,
                   [&trayIcon](bool visible) { trayIcon.setVisible(visible); });
  QObject::connect(&nativeShell, &NativeShell::trayPreviewEnabledChanged,
                   [statusAction](bool enabled) {
                     statusAction->setVisible(enabled);
                   });

  QObject::connect(showAction, &QAction::triggered, [&view]() {
    view.show();
    view.raise();
    view.activateWindow();
  });

  QObject::connect(quitAction, &QAction::triggered, [&view, &nodeManager]() {
    view.setExplicitQuit(true);
    nodeManager.stop(5000);
    QCoreApplication::quit();
  });

  QObject::connect(&nativeShell, &NativeShell::quitRequested,
                   [&view, &nodeManager]() {
                     view.setExplicitQuit(true);
                     nodeManager.stop(5000);
                   });

  QObject::connect(
      &trayIcon, &QSystemTrayIcon::activated,
      [&view](QSystemTrayIcon::ActivationReason reason) {
        if (reason == QSystemTrayIcon::Trigger ||
            reason == QSystemTrayIcon::DoubleClick) {
          view.show();
          view.raise();
          view.activateWindow();
        }
      });

  trayIcon.show();

  QObject::connect(&nodeManager, &NodeProcessManager::ready,
                   [&view, &nativeShell, statusAction](const QUrl &url,
                                                       const QString &token) {
                     nativeShell.setBootstrapToken(token);
                     statusAction->setText(QStringLiteral("Node Core 运行中"));
                     view.load(url);
                   });

  QObject::connect(&nodeManager, &NodeProcessManager::errorOccurred,
                   [&view, statusAction](const QString &error) {
                     statusAction->setText(QStringLiteral("Node Core 异常"));
                     QMessageBox::warning(
                         &view, QStringLiteral("Node Core 异常"),
                         QStringLiteral("Kiss Worker 后台服务发生故障: %1").arg(error));
                   });

  if (!nodeManager.start()) {
    QMessageBox::critical(
        nullptr, QStringLiteral("Kiss Worker 启动失败"),
        QStringLiteral("无法启动 Node Core 进程: %1").arg(serverScript));
    return 3;
  }

  const int exitCode = app.exec();
  nodeManager.stop(5000);
  return exitCode;
}
