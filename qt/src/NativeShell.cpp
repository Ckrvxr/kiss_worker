#include "NativeShell.h"

#include <QCoreApplication>
#include <QFileDialog>
#include <utility>

NativeShell::NativeShell(QString bootstrapToken, QWidget *parentWindow,
                         QObject *parent)
    : QObject(parent),
      m_bootstrapToken(std::move(bootstrapToken)),
      m_parentWindow(parentWindow) {}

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

void NativeShell::quitApp() {
  emit quitRequested();
  QCoreApplication::quit();
}
