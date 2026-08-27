#include "AgentBridge.h"

#include <QCryptographicHash>
#include <QDir>
#include <QFile>
#include <QFileDialog>
#include <QFileInfo>
#include <QJsonArray>
#include <QJsonDocument>
#include <QJsonValue>
#include <QStringList>

#include "PiProcess.h"

namespace {

constexpr qsizetype kMaxPromptCharacters = 1024 * 1024;

QString jsonValueText(const QJsonValue &value) {
  if (value.isString()) return value.toString();
  if (value.isNull() || value.isUndefined()) return {};

  if (value.isObject()) {
    const QJsonObject object = value.toObject();
    const QJsonValue content = object.value(QStringLiteral("content"));
    if (content.isArray()) {
      QStringList parts;
      for (const QJsonValue &item : content.toArray()) {
        if (!item.isObject()) continue;
        const QJsonObject part = item.toObject();
        if (part.value(QStringLiteral("type")).toString() ==
            QStringLiteral("text")) {
          parts << part.value(QStringLiteral("text")).toString();
        }
      }
      if (!parts.isEmpty()) return parts.join(QLatin1Char('\n'));
    }
  }

  return QString::fromUtf8(
      QJsonDocument::fromVariant(value.toVariant()).toJson(
          QJsonDocument::Compact));
}

QJsonObject eventWithSession(const QString &type, const QString &sessionId) {
  return {{QStringLiteral("type"), type},
          {QStringLiteral("sessionId"), sessionId}};
}

QString historyText(const QJsonValue &value) {
  if (value.isString()) return value.toString();
  if (value.isArray()) {
    QStringList parts;
    for (const QJsonValue &item : value.toArray()) {
      if (item.isString()) {
        parts << item.toString();
        continue;
      }
      if (!item.isObject()) continue;
      const QJsonObject block = item.toObject();
      if (block.value(QStringLiteral("type")).toString() ==
          QStringLiteral("text")) {
        parts << block.value(QStringLiteral("text")).toString();
      }
    }
    return parts.join(QString());
  }
  if (value.isObject()) {
    const QJsonObject object = value.toObject();
    if (object.value(QStringLiteral("type")).toString() ==
        QStringLiteral("text")) {
      return object.value(QStringLiteral("text")).toString();
    }
    return historyText(object.value(QStringLiteral("content")));
  }
  return {};
}

int lastAssistantIndex(const QJsonArray &messages) {
  for (int index = messages.size() - 1; index >= 0; --index) {
    if (messages.at(index).toObject().value(QStringLiteral("role")) ==
        QStringLiteral("assistant")) {
      return index;
    }
  }
  return -1;
}

void appendHistoryTool(QJsonArray *messages, const QString &toolCallId,
                       const QString &toolName, const QString &output,
                       bool isError) {
  if (!messages) return;
  const int assistantIndex = lastAssistantIndex(*messages);
  if (assistantIndex < 0) return;

  QJsonObject assistant = messages->at(assistantIndex).toObject();
  QJsonArray tools = assistant.value(QStringLiteral("tools")).toArray();
  int toolIndex = -1;
  for (int index = 0; index < tools.size(); ++index) {
    if (tools.at(index).toObject().value(QStringLiteral("id")).toString() ==
        toolCallId) {
      toolIndex = index;
      break;
    }
  }

  QJsonObject tool{{QStringLiteral("id"), toolCallId},
                   {QStringLiteral("name"), toolName},
                   {QStringLiteral("output"), output},
                   {QStringLiteral("isError"), isError}};
  if (toolIndex >= 0) {
    tools.replace(toolIndex, tool);
  } else {
    tools.append(tool);
  }
  assistant.insert(QStringLiteral("tools"), tools);
  messages->replace(assistantIndex, assistant);
}

QJsonObject historyFromPiMessages(const QJsonArray &piMessages) {
  QJsonArray messages;
  for (int index = 0; index < piMessages.size(); ++index) {
    const QJsonObject message = piMessages.at(index).toObject();
    const QString role = message.value(QStringLiteral("role")).toString();

    if (role == QStringLiteral("user")) {
      messages.append(
          QJsonObject{{QStringLiteral("id"), QStringLiteral("history-%1").arg(index)},
                      {QStringLiteral("role"), QStringLiteral("user")},
                      {QStringLiteral("content"),
                       historyText(message.value(QStringLiteral("content")))},
                      {QStringLiteral("tools"), QJsonArray{}},
                      {QStringLiteral("status"), QStringLiteral("completed")}});
      continue;
    }

    if (role == QStringLiteral("assistant")) {
      QJsonArray tools;
      QStringList textParts;
      const QJsonValue content = message.value(QStringLiteral("content"));
      if (content.isString()) {
        textParts << content.toString();
      } else if (content.isArray()) {
        for (const QJsonValue &item : content.toArray()) {
          const QJsonObject block = item.toObject();
          const QString blockType =
              block.value(QStringLiteral("type")).toString();
          if (blockType == QStringLiteral("text")) {
            textParts << block.value(QStringLiteral("text")).toString();
          } else if (blockType == QStringLiteral("toolCall")) {
            tools.append(
                QJsonObject{{QStringLiteral("id"),
                             block.value(QStringLiteral("id")).toString()},
                            {QStringLiteral("name"),
                             block.value(QStringLiteral("name")).toString()},
                            {QStringLiteral("output"), QString()},
                            {QStringLiteral("isError"), false}});
          }
        }
      }

      const QString stopReason =
          message.value(QStringLiteral("stopReason")).toString();
      const bool isError = stopReason == QStringLiteral("error") ||
                           stopReason == QStringLiteral("aborted");
      QJsonObject normalized{
          {QStringLiteral("id"), QStringLiteral("history-%1").arg(index)},
          {QStringLiteral("role"), QStringLiteral("assistant")},
          {QStringLiteral("content"), textParts.join(QString())},
          {QStringLiteral("tools"), tools},
          {QStringLiteral("status"),
           isError ? QStringLiteral("error") : QStringLiteral("completed")}};
      if (isError && message.value(QStringLiteral("errorMessage")).isString()) {
        normalized.insert(QStringLiteral("error"),
                          message.value(QStringLiteral("errorMessage")));
      }
      messages.append(normalized);
      continue;
    }

    if (role == QStringLiteral("toolResult")) {
      appendHistoryTool(
          &messages, message.value(QStringLiteral("toolCallId")).toString(),
          message.value(QStringLiteral("toolName")).toString(),
          historyText(message.value(QStringLiteral("content"))),
          message.value(QStringLiteral("isError")).toBool());
      continue;
    }

    if (role == QStringLiteral("bashExecution")) {
      appendHistoryTool(
          &messages, QStringLiteral("bash-%1").arg(index), QStringLiteral("bash"),
          message.value(QStringLiteral("output")).toString(),
          message.value(QStringLiteral("cancelled")).toBool() ||
              message.value(QStringLiteral("exitCode")).toInt() != 0);
    }
  }

  return {{QStringLiteral("messages"), messages}};
}

QString piAssistantError(const QJsonObject &message) {
  const QString stopReason =
      message.value(QStringLiteral("stopReason")).toString();
  if (stopReason != QStringLiteral("error") &&
      stopReason != QStringLiteral("aborted")) {
    return {};
  }
  const QString errorMessage =
      message.value(QStringLiteral("errorMessage")).toString();
  return errorMessage.isEmpty() ? QStringLiteral("Pi agent stopped with an error.")
                                : errorMessage;
}

}  // namespace

AgentBridge::AgentBridge(const QString &piProgram, const QString &appDataRoot,
                         QObject *parent)
    : AgentBridge(piProgram, appDataRoot, {}, parent) {}

AgentBridge::AgentBridge(const QString &piProgram, const QString &appDataRoot,
                         const PiLaunchOptions &launchOptions, QObject *parent)
    : QObject(parent),
      piProgram_(piProgram),
      appDataRoot_(appDataRoot),
      launchOptions_(launchOptions) {}

AgentBridge::~AgentBridge() { clearSession(); }

void AgentBridge::openProjectSession(const QString &projectPath) {
  const QFileInfo projectInfo(projectPath);
  const QString canonicalProjectPath = projectInfo.canonicalFilePath();
  if (!projectInfo.isAbsolute() || !projectInfo.isDir() ||
      canonicalProjectPath.isEmpty()) {
    emitError({}, QStringLiteral("INVALID_PROJECT"),
              QStringLiteral("Project directory is unavailable."));
    return;
  }

  if (process_ && process_->isRunning()) {
    if (activeProjectPath_ == canonicalProjectPath) {
      if (sessionReady_)
        emit sessionReady(activeSessionId_, activeProjectPath_, sessionHistory_);
    } else {
      emitError({}, QStringLiteral("SESSION_BUSY"),
                QStringLiteral("Another project session is already open."));
    }
    return;
  }

  QString agentDir;
  QString sessionDir;
  QString directoryError;
  if (!ensurePrivateDirectories(&agentDir, &sessionDir, &directoryError)) {
    emitError({}, QStringLiteral("PRIVATE_STORAGE_UNAVAILABLE"),
              directoryError);
    return;
  }

  activeProjectPath_ = canonicalProjectPath;
  activeSessionId_ = projectSessionId(canonicalProjectPath);
  sessionHistory_ = {};
  sessionReady_ = false;
  historyResponseReceived_ = false;
  pendingSessionSetupResponses_ = 0;
  stoppingIntentionally_ = false;

  process_ = std::make_unique<PiProcess>();
  connect(process_.get(), &PiProcess::jsonObjectReceived, this,
          &AgentBridge::handlePiObject);
  connect(process_.get(), &PiProcess::parserError, this,
          &AgentBridge::handleParserError);
  connect(process_.get(), &PiProcess::processError, this,
          &AgentBridge::handleProcessError);
  connect(process_.get(), &PiProcess::processFinished, this,
          &AgentBridge::handleProcessFinished);

  QString processError;
  if (!process_->start(piProgram_, canonicalProjectPath, agentDir, sessionDir,
                       &processError, activeSessionId_, launchOptions_)) {
    emitError(activeSessionId_, QStringLiteral("PI_START_FAILED"),
              processError);
    clearSession();
    return;
  }

  if (!launchOptions_.provider.isEmpty() && !launchOptions_.model.isEmpty()) {
    ++pendingSessionSetupResponses_;
    if (!process_->setModel(launchOptions_.provider, launchOptions_.model)) {
      emitError(activeSessionId_, QStringLiteral("PI_SESSION_CONFIG_FAILED"),
                QStringLiteral("Pi did not accept the model configuration."));
      stoppingIntentionally_ = true;
      clearSession();
      return;
    }
  }
  if (!launchOptions_.thinkingLevel.isEmpty()) {
    ++pendingSessionSetupResponses_;
    if (!process_->setThinkingLevel(launchOptions_.thinkingLevel)) {
      emitError(activeSessionId_, QStringLiteral("PI_SESSION_CONFIG_FAILED"),
                QStringLiteral("Pi did not accept the thinking configuration."));
      stoppingIntentionally_ = true;
      clearSession();
      return;
    }
  }

  // Pi RPC does not emit a startup "session" event. The history response is
  // the first protocol response that proves the process is ready for prompts.
  if (!process_->getMessages()) {
    emitError(activeSessionId_, QStringLiteral("PI_SESSION_HISTORY_FAILED"),
              QStringLiteral("Pi did not accept the history request."));
    stoppingIntentionally_ = true;
    clearSession();
  }
}

bool AgentBridge::prompt(const QString &sessionId, const QString &message) {
  if (!hasSession(sessionId)) {
    emitError(sessionId, QStringLiteral("UNKNOWN_SESSION"),
              QStringLiteral("Session is not open."));
    return false;
  }
  if (message.trimmed().isEmpty()) {
    emitError(sessionId, QStringLiteral("INVALID_PROMPT"),
              QStringLiteral("Prompt must not be empty."));
    return false;
  }
  if (message.size() > kMaxPromptCharacters) {
    emitError(sessionId, QStringLiteral("INVALID_PROMPT"),
              QStringLiteral("Prompt is too large."));
    return false;
  }
  if (!process_->prompt(message)) {
    emitError(sessionId, QStringLiteral("PI_NOT_READY"),
              QStringLiteral("Pi process is not ready."));
    return false;
  }
  return true;
}

bool AgentBridge::abort(const QString &sessionId) {
  if (!hasSession(sessionId)) {
    emitError(sessionId, QStringLiteral("UNKNOWN_SESSION"),
              QStringLiteral("Session is not open."));
    return false;
  }
  if (!process_->abort()) {
    emitError(sessionId, QStringLiteral("PI_NOT_READY"),
              QStringLiteral("Pi process is not ready."));
    return false;
  }
  return true;
}

void AgentBridge::close(const QString &sessionId) {
  if (!hasSession(sessionId)) {
    emitError(sessionId, QStringLiteral("UNKNOWN_SESSION"),
              QStringLiteral("Session is not open."));
    return;
  }

  const QString closedSessionId = activeSessionId_;
  stoppingIntentionally_ = true;
  clearSession();
  emit sessionClosed(closedSessionId);
}

QString AgentBridge::pickProjectDirectory() {
  const QString selectedPath = QFileDialog::getExistingDirectory(
      nullptr, QStringLiteral("Open project folder"), QDir::homePath(),
      QFileDialog::ShowDirsOnly | QFileDialog::DontResolveSymlinks);
  return selectedPath;
}

void AgentBridge::handlePiObject(const QJsonObject &object) {
  const QString type = object.value(QStringLiteral("type")).toString();
  if (type == QStringLiteral("session")) {
    const QString sessionId = object.value(QStringLiteral("id")).toString();
    if (sessionId.isEmpty() || sessionId != activeSessionId_) {
      emitError(activeSessionId_, QStringLiteral("SESSION_MISMATCH"),
                QStringLiteral("Pi returned an unexpected session."));
      stoppingIntentionally_ = true;
      clearSession();
      return;
    }
    return;
  }

  if (type == QStringLiteral("response")) {
    const QString command = object.value(QStringLiteral("command")).toString();
    if (command == QStringLiteral("set_model") ||
        command == QStringLiteral("set_thinking_level")) {
      if (!object.value(QStringLiteral("success")).toBool()) {
        const QString error = object.value(QStringLiteral("error")).toString();
        emitError(activeSessionId_, QStringLiteral("PI_SESSION_CONFIG_FAILED"),
                  error.isEmpty() ? QStringLiteral("Pi rejected the session configuration.")
                                  : error);
        stoppingIntentionally_ = true;
        clearSession();
        return;
      }
      if (pendingSessionSetupResponses_ > 0) --pendingSessionSetupResponses_;
      maybeMarkSessionReady();
      return;
    }
    if (command != QStringLiteral("get_messages")) return;
    const QJsonObject data = object.value(QStringLiteral("data")).toObject();
    if (!object.value(QStringLiteral("success")).toBool() ||
        !data.value(QStringLiteral("messages")).isArray()) {
      emitError(activeSessionId_, QStringLiteral("PI_SESSION_HISTORY_FAILED"),
                QStringLiteral("Pi returned invalid session history."));
      stoppingIntentionally_ = true;
      clearSession();
      return;
    }
    sessionHistory_ =
        historyFromPiMessages(data.value(QStringLiteral("messages")).toArray());
    historyResponseReceived_ = true;
    maybeMarkSessionReady();
    return;
  }

  if (activeSessionId_.isEmpty()) return;

  if (type == QStringLiteral("agent_start")) {
    currentTurnErrorReported_ = false;
    emit agentEvent(eventWithSession(QStringLiteral("agent_start"),
                                     activeSessionId_));
    return;
  }

  if (type == QStringLiteral("agent_end")) {
    emit agentEvent(
        eventWithSession(QStringLiteral("agent_end"), activeSessionId_));
    return;
  }

  if (type == QStringLiteral("message_end") ||
      type == QStringLiteral("turn_end")) {
    const QString errorMessage =
        piAssistantError(object.value(QStringLiteral("message")).toObject());
    if (!errorMessage.isEmpty() && !currentTurnErrorReported_) {
      currentTurnErrorReported_ = true;
      QJsonObject event =
          eventWithSession(QStringLiteral("agent_error"), activeSessionId_);
      event.insert(QStringLiteral("code"), QStringLiteral("PI_AGENT_ERROR"));
      event.insert(QStringLiteral("message"), errorMessage);
      emit agentEvent(event);
    }
    return;
  }

  if (type == QStringLiteral("message_update")) {
    const QJsonObject messageEvent =
        object.value(QStringLiteral("assistantMessageEvent")).toObject();
    const QString messageType =
        messageEvent.value(QStringLiteral("type")).toString();
    if (messageType == QStringLiteral("text_delta")) {
      const QString delta =
          messageEvent.value(QStringLiteral("delta")).toString();
      if (!messageEvent.value(QStringLiteral("delta")).isString()) {
        emitError(activeSessionId_, QStringLiteral("PI_RPC_INVALID_OUTPUT"),
                  QStringLiteral("Pi returned a text event without text."));
        return;
      }
      QJsonObject event =
          eventWithSession(QStringLiteral("text_delta"), activeSessionId_);
      event.insert(QStringLiteral("delta"), delta);
      emit agentEvent(event);
    }
    return;
  }

  if (type == QStringLiteral("tool_execution_start")) {
    const QString toolCallId =
        object.value(QStringLiteral("toolCallId")).toString();
    const QString toolName = object.value(QStringLiteral("toolName")).toString();
    if (toolCallId.isEmpty() || toolName.isEmpty()) return;
    QJsonObject event =
        eventWithSession(QStringLiteral("tool_start"), activeSessionId_);
    event.insert(QStringLiteral("toolCallId"), toolCallId);
    event.insert(QStringLiteral("toolName"), toolName);
    emit agentEvent(event);
    return;
  }

  if (type == QStringLiteral("tool_execution_update") ||
      type == QStringLiteral("tool_execution_end")) {
    const QString toolCallId =
        object.value(QStringLiteral("toolCallId")).toString();
    const QString toolName = object.value(QStringLiteral("toolName")).toString();
    if (toolCallId.isEmpty() || toolName.isEmpty()) return;
    const bool isEnd = type == QStringLiteral("tool_execution_end");
    QJsonObject event = eventWithSession(
        isEnd ? QStringLiteral("tool_end") : QStringLiteral("tool_update"),
        activeSessionId_);
    event.insert(QStringLiteral("toolCallId"), toolCallId);
    event.insert(QStringLiteral("toolName"), toolName);
    event.insert(QStringLiteral("output"),
                 jsonValueText(object.value(isEnd ? QStringLiteral("result")
                                                  : QStringLiteral("partialResult"))));
    if (isEnd) event.insert(QStringLiteral("isError"),
                            object.value(QStringLiteral("isError")).toBool());
    emit agentEvent(event);
  }
}

void AgentBridge::handleParserError(const QString &message) {
  emitError(activeSessionId_, QStringLiteral("PI_RPC_INVALID_OUTPUT"),
            message);
}

void AgentBridge::handleProcessError(const QString &message) {
  if (stoppingIntentionally_) return;
  Q_UNUSED(message);
  emitError(activeSessionId_, QStringLiteral("PI_PROCESS_ERROR"),
            QStringLiteral("Pi process failed to start or communicate."));
}

void AgentBridge::handleProcessFinished(int exitCode,
                                        QProcess::ExitStatus status) {
  Q_UNUSED(status);
  if (stoppingIntentionally_) return;
  if (!activeSessionId_.isEmpty() && !sessionReady_) {
    emitError(activeSessionId_, QStringLiteral("PI_SESSION_NOT_READY"),
              QStringLiteral("Pi did not open the requested session."));
  } else if (!activeSessionId_.isEmpty() && exitCode != 0) {
    emitError(activeSessionId_, QStringLiteral("PI_PROCESS_EXITED"),
              QStringLiteral("Pi process exited unexpectedly."));
  }
}

bool AgentBridge::hasSession(const QString &sessionId) const {
  return process_ && process_->isRunning() && sessionReady_ &&
         !activeSessionId_.isEmpty() && sessionId == activeSessionId_;
}

bool AgentBridge::ensurePrivateDirectories(QString *agentDir,
                                           QString *sessionDir,
                                           QString *error) const {
  const QFileInfo rootInfo(appDataRoot_);
  if (appDataRoot_.isEmpty() || !rootInfo.isAbsolute() || !rootInfo.isDir()) {
    if (error) *error = QStringLiteral("Application data root is unavailable.");
    return false;
  }

  const QString canonicalRootPath = rootInfo.canonicalFilePath();
  if (canonicalRootPath.isEmpty()) {
    if (error) *error = QStringLiteral("Application data root is unavailable.");
    return false;
  }

  QDir root(canonicalRootPath);
  if (!root.mkpath(QStringLiteral("pi-agent")) ||
      !root.mkpath(QStringLiteral("sessions"))) {
    if (error) *error = QStringLiteral("Cannot create private Pi directories.");
    return false;
  }

  const QFile::Permissions privatePermissions =
      QFile::ReadOwner | QFile::WriteOwner | QFile::ExeOwner;
  if (!QFile::setPermissions(canonicalRootPath, privatePermissions) ||
      !QFile::setPermissions(root.filePath(QStringLiteral("pi-agent")),
                             privatePermissions) ||
      !QFile::setPermissions(root.filePath(QStringLiteral("sessions")),
                             privatePermissions)) {
    if (error) *error = QStringLiteral("Cannot secure private Pi directories.");
    return false;
  }

  const QString rootPrefix = canonicalRootPath.endsWith(QDir::separator())
                                 ? canonicalRootPath
                                 : canonicalRootPath + QDir::separator();
  const QString canonicalAgentDir =
      QFileInfo(root.filePath(QStringLiteral("pi-agent"))).canonicalFilePath();
  const QString canonicalSessionDir =
      QFileInfo(root.filePath(QStringLiteral("sessions"))).canonicalFilePath();
  if (canonicalAgentDir.isEmpty() || canonicalSessionDir.isEmpty() ||
      !canonicalAgentDir.startsWith(rootPrefix) ||
      !canonicalSessionDir.startsWith(rootPrefix)) {
    if (error) *error = QStringLiteral("Private Pi directories escape the application root.");
    return false;
  }

  *agentDir = canonicalAgentDir;
  *sessionDir = canonicalSessionDir;
  return true;
}

QString AgentBridge::projectSessionId(const QString &projectPath) const {
  const QByteArray digest =
      QCryptographicHash::hash(projectPath.toUtf8(), QCryptographicHash::Sha256)
          .toHex();
  return QStringLiteral("kiss-") + QString::fromLatin1(digest.left(32));
}

void AgentBridge::emitError(const QString &sessionId, const QString &code,
                            const QString &message) {
  emit agentError(sessionId, code, message);
}

void AgentBridge::maybeMarkSessionReady() {
  if (sessionReady_ || !historyResponseReceived_ ||
      pendingSessionSetupResponses_ > 0 || activeSessionId_.isEmpty()) {
    return;
  }

  sessionReady_ = true;
  emit sessionReady(activeSessionId_, activeProjectPath_, sessionHistory_);
  emit agentEvent(eventWithSession(QStringLiteral("session_ready"),
                                    activeSessionId_));
}

void AgentBridge::clearSession() {
  if (process_) {
    process_->stop();
    process_.reset();
  }
  activeSessionId_.clear();
  activeProjectPath_.clear();
  sessionHistory_ = {};
  sessionReady_ = false;
  historyResponseReceived_ = false;
  pendingSessionSetupResponses_ = 0;
  currentTurnErrorReported_ = false;
}
