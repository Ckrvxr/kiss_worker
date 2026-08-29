#include "NodeProcessManager.h"

#include <QJsonDocument>
#include <QJsonObject>
#include <utility>

NodeProcessManager::NodeProcessManager(QString nodeProgram,
                                       QString serverScript, QObject *parent)
    : QObject(parent),
      m_nodeProgram(std::move(nodeProgram)),
      m_serverScript(std::move(serverScript)),
      m_process(new QProcess(this)) {
  connect(m_process, &QProcess::readyReadStandardOutput, this,
          &NodeProcessManager::handleReadyReadStandardOutput);
  connect(m_process, &QProcess::readyReadStandardError, this,
          &NodeProcessManager::handleReadyReadStandardError);
  connect(m_process,
          QOverload<int, QProcess::ExitStatus>::of(&QProcess::finished), this,
          &NodeProcessManager::handleProcessFinished);
  connect(m_process, &QProcess::errorOccurred, this,
          &NodeProcessManager::handleProcessError);
}

NodeProcessManager::~NodeProcessManager() {
  stop(2000);
}

bool NodeProcessManager::start() {
  if (m_process->state() != QProcess::NotRunning) {
    return true;
  }
  m_isReady = false;
  m_stopping = false;
  m_bootstrapToken.clear();
  m_serverUrl.clear();
  m_stdoutBuffer.clear();

  QStringList arguments;
  arguments << m_serverScript;

  m_process->start(m_nodeProgram, arguments);
  return m_process->waitForStarted(5000);
}

void NodeProcessManager::stop(int timeoutMs) {
  if (m_process->state() == QProcess::NotRunning) {
    return;
  }
  m_stopping = true;
  m_process->terminate();
  if (!m_process->waitForFinished(timeoutMs)) {
    m_process->kill();
    m_process->waitForFinished(1000);
  }
}

bool NodeProcessManager::isRunning() const {
  return m_process->state() != QProcess::NotRunning;
}

bool NodeProcessManager::isReady() const {
  return m_isReady;
}

QString NodeProcessManager::bootstrapToken() const {
  return m_bootstrapToken;
}

QUrl NodeProcessManager::serverUrl() const {
  return m_serverUrl;
}

QString NodeProcessManager::serverInstanceId() const {
  return m_serverInstanceId;
}

void NodeProcessManager::handleReadyReadStandardOutput() {
  m_stdoutBuffer.append(m_process->readAllStandardOutput());
  while (true) {
    const int newlineIndex = m_stdoutBuffer.indexOf('\n');
    if (newlineIndex < 0) break;
    const QByteArray line = m_stdoutBuffer.left(newlineIndex).trimmed();
    m_stdoutBuffer.remove(0, newlineIndex + 1);
    if (!line.isEmpty()) {
      parseLine(line);
    }
  }
}

void NodeProcessManager::handleReadyReadStandardError() {
  const QByteArray err = m_process->readAllStandardError();
  if (!err.isEmpty()) {
    qWarning("Node server stderr: %s", err.constData());
  }
}

void NodeProcessManager::parseLine(const QByteArray &line) {
  const QJsonDocument doc = QJsonDocument::fromJson(line);
  if (!doc.isObject()) return;
  const QJsonObject obj = doc.object();
  const QString event = obj.value(QStringLiteral("event")).toString();

  if (event == QStringLiteral("server.bootstrap")) {
    m_bootstrapToken = obj.value(QStringLiteral("token")).toString();
  } else if (event == QStringLiteral("server.ready")) {
    const QString host = obj.value(QStringLiteral("host")).toString();
    const int port = obj.value(QStringLiteral("port")).toInt();
    m_serverInstanceId = obj.value(QStringLiteral("serverInstanceId")).toString();
    m_serverUrl = QUrl(QStringLiteral("http://%1:%2").arg(host).arg(port));
    m_isReady = true;
    emit ready(m_serverUrl, m_bootstrapToken);
  }
}

void NodeProcessManager::handleProcessFinished(int exitCode,
                                               QProcess::ExitStatus exitStatus) {
  m_isReady = false;
  emit processExited(exitCode, exitStatus);
  if (!m_stopping) {
    emit errorOccurred(
        QStringLiteral("Node server process exited unexpectedly (code: %1)")
            .arg(exitCode));
  }
}

void NodeProcessManager::handleProcessError(QProcess::ProcessError error) {
  if (!m_stopping) {
    emit errorOccurred(QStringLiteral("Node process error: %1").arg(error));
  }
}
