#include "NativeShell.h"

#if defined(Q_OS_MACOS)
#include "MacWindowChrome.h"
#endif

#include <QCoreApplication>
#include <QDesktopServices>
#include <QDir>
#include <QFileDialog>
#include <QFileInfo>
#include <QGuiApplication>
#include <QProcess>
#include <QSaveFile>
#include <QStandardPaths>
#include <QTextStream>
#include <QUrl>
#include <QScreen>
#include <QSettings>
#include <QXmlStreamWriter>
#include <QWindow>
#include <utility>

#if defined(Q_OS_MACOS)
#include <unistd.h>
#endif

namespace {

constexpr auto kWindowGeometryKey = "window/geometry";
constexpr auto kWindowStateKey = "window/state";
constexpr int kDefaultWindowWidth = 1280;
constexpr int kDefaultWindowHeight = 860;

#if defined(Q_OS_MACOS)
constexpr auto kLaunchAgentLabel = "com.kiss-worker.desktop";

QString launchAgentPath() {
  return QDir(QStandardPaths::writableLocation(QStandardPaths::HomeLocation))
      .filePath(QStringLiteral("Library/LaunchAgents/%1.plist")
                    .arg(QString::fromUtf8(kLaunchAgentLabel)));
}

bool writeLaunchAgent(const QString &path, const QString &program,
                      bool enabled) {
  QSaveFile file(path);
  if (!file.open(QIODevice::WriteOnly | QIODevice::Text)) return false;

  QXmlStreamWriter xml(&file);
  xml.setAutoFormatting(true);
  xml.writeStartDocument();
  xml.writeStartElement(QStringLiteral("plist"));
  xml.writeAttribute(QStringLiteral("version"), QStringLiteral("1.0"));
  xml.writeStartElement(QStringLiteral("dict"));
  xml.writeTextElement(QStringLiteral("key"), QStringLiteral("Label"));
  xml.writeTextElement(QStringLiteral("string"),
                       QString::fromUtf8(kLaunchAgentLabel));
  xml.writeTextElement(QStringLiteral("key"),
                       QStringLiteral("ProgramArguments"));
  xml.writeStartElement(QStringLiteral("array"));
  xml.writeTextElement(QStringLiteral("string"), program);
  xml.writeTextElement(QStringLiteral("string"), QStringLiteral("--background"));
  xml.writeEndElement();
  xml.writeTextElement(QStringLiteral("key"), QStringLiteral("RunAtLoad"));
  if (enabled) {
    xml.writeEmptyElement(QStringLiteral("true"));
  } else {
    xml.writeEmptyElement(QStringLiteral("false"));
  }
  xml.writeTextElement(QStringLiteral("key"),
                       QStringLiteral("ProcessType"));
  xml.writeTextElement(QStringLiteral("string"), QStringLiteral("Background"));
  xml.writeEndElement();
  xml.writeEndElement();
  xml.writeEndDocument();
  if (!xml.hasError() && file.commit()) {
    QFile::setPermissions(path, QFileDevice::ReadOwner | QFileDevice::WriteOwner);
    return true;
  }
  return false;
}

int launchAgentUid() { return static_cast<int>(getuid()); }

void unloadLaunchAgent() {
  QProcess::execute(
      QStringLiteral("/bin/launchctl"),
      {QStringLiteral("bootout"),
       QStringLiteral("gui/%1/%2").arg(launchAgentUid()).arg(
           QString::fromUtf8(kLaunchAgentLabel))});
}
#endif

void centerWindow(QWidget *window) {
  if (!window) return;

  QScreen *screen = window->screen();
  if (!screen) screen = QGuiApplication::primaryScreen();
  if (!screen) return;

  const QRect available = screen->availableGeometry();
  const QSize size(
      qMin(kDefaultWindowWidth, available.width()),
      qMin(kDefaultWindowHeight, available.height()));
  window->resize(size);
  window->move(available.center() - QPoint(size.width() / 2,
                                           size.height() / 2));
}

}  // namespace

NativeShell::NativeShell(QString bootstrapToken, QWidget *parentWindow,
                         QObject *parent)
    : QObject(parent),
      m_bootstrapToken(std::move(bootstrapToken)),
      m_parentWindow(parentWindow) {}

void NativeShell::configureWindowChrome() {
#if defined(Q_OS_MACOS)
  if (!m_parentWindow) return;

  // Extend the WebEngine content into the native titlebar without replacing
  // AppKit's traffic-light controls with a frameless custom titlebar.
  m_parentWindow->setAttribute(Qt::WA_ContentsMarginsRespectsSafeArea, false);
  m_parentWindow->setContentsMargins(0, 0, 0, 0);
  m_parentWindow->setWindowFlag(Qt::ExpandedClientAreaHint, true);
  m_parentWindow->setWindowFlag(Qt::NoTitleBarBackgroundHint, true);
  applyMacOSWindowChrome(m_parentWindow);
#endif
}

bool NativeShell::setLaunchAtLogin(bool enabled) {
#if defined(Q_OS_MACOS)
  const QString path = launchAgentPath();
  const QString directory = QFileInfo(path).absolutePath();
  if (!QDir().mkpath(directory)) return false;

  unloadLaunchAgent();
  if (!writeLaunchAgent(path, QCoreApplication::applicationFilePath(), enabled)) {
    return false;
  }
  if (!enabled) return true;
  return QProcess::execute(
             QStringLiteral("/bin/launchctl"),
             {QStringLiteral("bootstrap"),
              QStringLiteral("gui/%1").arg(launchAgentUid()), path}) == 0;
#else
  Q_UNUSED(enabled);
  return false;
#endif
}

void NativeShell::setBootstrapToken(const QString &token) {
  if (m_bootstrapToken != token) {
    m_bootstrapToken = token;
    emit bootstrapTokenChanged(m_bootstrapToken);
  }
}

QString NativeShell::getBootstrapToken() const {
  return m_bootstrapToken;
}

bool NativeShell::trayVisible() const { return m_trayVisible; }

bool NativeShell::trayPreviewEnabled() const { return m_trayPreviewEnabled; }

void NativeShell::setTrayVisible(bool visible) {
  if (m_trayVisible == visible) return;
  m_trayVisible = visible;
  emit trayVisibleChanged(m_trayVisible);
}

void NativeShell::setTrayPreviewEnabled(bool enabled) {
  if (m_trayPreviewEnabled == enabled) return;
  m_trayPreviewEnabled = enabled;
  emit trayPreviewEnabledChanged(m_trayPreviewEnabled);
}

QString NativeShell::pickProjectDirectory() {
  // QWebChannel treats JavaScript callback arguments as response handlers and
  // invokes this slot with zero C++ arguments. Returning the selected path
  // lets the channel resolve its Promise on both Accept and Cancel, including
  // closing the native panel with macOS window controls.
  return QFileDialog::getExistingDirectory(
      nullptr, QStringLiteral("选择项目文件夹"));
}

namespace {

bool openDirectory(const QString &directory) {
  if (!QDir().mkpath(directory)) return false;
  return QDesktopServices::openUrl(QUrl::fromLocalFile(directory));
}

}  // namespace

bool NativeShell::openUserSkillsDirectory() {
  const QString directory =
      QDir::home().filePath(QStringLiteral(".agents/skills"));
  return openDirectory(directory);
}

bool NativeShell::openApplicationSkillsDirectory() {
  const QString directory =
      QDir::home().filePath(QStringLiteral(".pi/agent/skills"));
  return openDirectory(directory);
}

void NativeShell::beginWindowMove() {
#if defined(Q_OS_MACOS)
  if (!m_parentWindow) return;

  QWindow *window = m_parentWindow->windowHandle();
  if (window) window->startSystemMove();
#endif
}

void NativeShell::minimizeWindow() {
  if (m_parentWindow) {
    m_parentWindow->showMinimized();
  }
}

void NativeShell::hideWindow() {
  if (m_parentWindow) {
    m_parentWindow->hide();
  }
}

void NativeShell::applyStartupWindowMode(const QString &mode) {
  if (!m_parentWindow) return;

  if (mode == QStringLiteral("restore-last")) {
    QSettings settings;
    const QByteArray geometry =
        settings.value(QString::fromUtf8(kWindowGeometryKey)).toByteArray();
    const int state =
        settings.value(QString::fromUtf8(kWindowStateKey),
                       static_cast<int>(Qt::WindowNoState))
            .toInt();
    const bool restored = !geometry.isEmpty() &&
                          m_parentWindow->restoreGeometry(geometry);
    if (restored) {
      if (state & Qt::WindowFullScreen) {
        m_parentWindow->showFullScreen();
      } else if (state & Qt::WindowMaximized) {
        m_parentWindow->showMaximized();
      } else {
        m_parentWindow->showNormal();
      }
    } else {
      m_parentWindow->showNormal();
      centerWindow(m_parentWindow);
    }
  } else {
    m_parentWindow->showNormal();
    centerWindow(m_parentWindow);
  }

  if (!m_startInBackground) {
    m_parentWindow->show();
    m_parentWindow->raise();
    m_parentWindow->activateWindow();
  } else {
    m_parentWindow->hide();
  }
  // Showing/restoring a QWidget can rebuild the native window style mask on
  // macOS, so apply the chrome after the final visibility transition too.
  configureWindowChrome();
}

void NativeShell::saveWindowState() const {
  if (!m_parentWindow) return;

  QSettings settings;
  settings.setValue(QString::fromUtf8(kWindowGeometryKey),
                   m_parentWindow->saveGeometry());
  settings.setValue(QString::fromUtf8(kWindowStateKey),
                   static_cast<int>(m_parentWindow->windowState()));
  settings.sync();
}

void NativeShell::quitApp() {
  emit quitRequested();
  QCoreApplication::quit();
}
