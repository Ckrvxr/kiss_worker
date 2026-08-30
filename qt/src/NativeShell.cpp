#include "NativeShell.h"

#if defined(Q_OS_MACOS)
#include "MacWindowChrome.h"
#endif

#include <QCoreApplication>
#include <QDesktopServices>
#include <QDir>
#include <QFileDialog>
#include <QGuiApplication>
#include <QUrl>
#include <QScreen>
#include <QSettings>
#include <QWindow>
#include <utility>

namespace {

constexpr auto kWindowGeometryKey = "window/geometry";
constexpr auto kWindowStateKey = "window/state";
constexpr int kDefaultWindowWidth = 1280;
constexpr int kDefaultWindowHeight = 860;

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

void NativeShell::setBootstrapToken(const QString &token) {
  if (m_bootstrapToken != token) {
    m_bootstrapToken = token;
    emit bootstrapTokenChanged(m_bootstrapToken);
  }
}

QString NativeShell::getBootstrapToken() const {
  return m_bootstrapToken;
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

  m_parentWindow->show();
  m_parentWindow->raise();
  m_parentWindow->activateWindow();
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
