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

void NativeShell::pickProjectDirectory(QJSValue callback) {
  const QString path = QFileDialog::getExistingDirectory(
      m_parentWindow, QStringLiteral("选择项目文件夹"));

  if (callback.isCallable()) {
    QJSValueList args;
    args << QJSValue(path);
    callback.call(args);
  }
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
