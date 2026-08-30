#include "AgentBridge.h"

#include <QDir>
#include <QDirIterator>
#include <QDesktopServices>
#include <QFile>
#include <QFileDialog>
#include <QFileInfo>
#include <QInputDialog>
#include <QJsonArray>
#include <QJsonDocument>
#include <QJsonParseError>
#include <QJsonValue>
#include <QLineEdit>
#include <QSaveFile>
#include <QSet>
#include <QStringList>
#include <QUrl>

#include "Jsonc.h"

namespace {

constexpr qsizetype kMaxPromptCharacters = 1024 * 1024;
constexpr qsizetype kMaxSessionIdCharacters = 128;
constexpr qsizetype kMaxSessionTitleCharacters = 256;
constexpr qsizetype kMaxSessionPathCharacters = 4096;
constexpr qint64 kMaxPiSessionHeaderBytes = 64 * 1024;
constexpr int kCurrentSessionIndexVersion = 1;
constexpr int kCurrentSettingsVersion = 1;
constexpr qsizetype kMaxSettingValueCharacters = 4096;

const QSet<QString> kPersistedSettingKeys = {
    QStringLiteral("language"),       QStringLiteral("show-tips"),
    QStringLiteral("confirmation"),   QStringLiteral("smart-suggestions"),
    QStringLiteral("theme"),          QStringLiteral("density"),
    QStringLiteral("animations"),     QStringLiteral("start-page"),
    QStringLiteral("welcome-message"), QStringLiteral("sidebar-width"),
    QStringLiteral("sidebar-search"),  QStringLiteral("message-density"),
    QStringLiteral("auto-scroll"),     QStringLiteral("tray-icon"),
    QStringLiteral("proxy-url"),       QStringLiteral("proxy-enabled"),
    QStringLiteral("default-prompt"),  QStringLiteral("project-context"),
    QStringLiteral("browser-use"),     QStringLiteral("computer-use"),
    QStringLiteral("web-search"),      QStringLiteral("paper-search"),
    QStringLiteral("ast-grep"),        QStringLiteral("mcp-status"),
    QStringLiteral("commands-enabled"),
    QStringLiteral("thinking-level"),  QStringLiteral("analysis-summary"),
    QStringLiteral("storage-status"),  QStringLiteral("integrity-status"),
    QStringLiteral("migration-status"), QStringLiteral("log-level"),
    QStringLiteral("debug-mode"),      QStringLiteral("feedback-topic"),
};

bool validTaskText(const QString &value, qsizetype maxCharacters) {
  if (value.isEmpty() || value.size() > maxCharacters || value.contains(QChar(0))) {
    return false;
  }
  return !value.trimmed().isEmpty();
}

bool validSessionObject(const QJsonObject &session) {
  const QString id = session.value(QStringLiteral("id")).toString();
  const QString title = session.value(QStringLiteral("title")).toString();
  const QString prompt = session.value(QStringLiteral("prompt")).toString();
  const QString folderPath =
      session.value(QStringLiteral("folderPath")).toString();
  return validTaskText(id, kMaxSessionIdCharacters) &&
         validTaskText(title, kMaxSessionTitleCharacters) &&
         validTaskText(prompt, kMaxPromptCharacters) &&
         validTaskText(folderPath, kMaxSessionPathCharacters) &&
         QFileInfo(folderPath).isAbsolute() &&
         session.value(QStringLiteral("status")).toString() ==
             QStringLiteral("recent");
}

bool validSettingsObject(const QJsonObject &settings) {
  if (settings.size() > kPersistedSettingKeys.size()) return false;
  for (const QString &key : settings.keys()) {
    if (!kPersistedSettingKeys.contains(key)) return false;
    const QJsonValue value = settings.value(key);
    if (value.isBool()) continue;
    if (!value.isString() ||
        value.toString().size() > kMaxSettingValueCharacters ||
        value.toString().contains(QChar(0))) {
      return false;
    }
  }
  return true;
}

QString jsonValueText(const QJsonValue &value) {
  if (value.isString()) return value.toString();
  if (value.isNull() || value.isUndefined()) return {};
  return QString::fromUtf8(
      QJsonDocument::fromVariant(value.toVariant()).toJson(
          QJsonDocument::Compact));
}

QJsonObject eventWithSession(const QString &type, const QString &sessionId) {
  return {{QStringLiteral("type"), type},
          {QStringLiteral("sessionId"), sessionId}};
}

void copyEventIdentity(const QJsonObject &source, QJsonObject *target) {
  if (!target) return;
  for (const QString &key : {QStringLiteral("eventId"),
                             QStringLiteral("turnId"),
                             QStringLiteral("messageId")}) {
    if (source.value(key).isString() && !source.value(key).toString().isEmpty())
      target->insert(key, source.value(key));
  }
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
      QJsonObject normalized{
          {QStringLiteral("id"), QStringLiteral("history-%1").arg(index)},
          {QStringLiteral("role"), QStringLiteral("user")},
          {QStringLiteral("content"),
           historyText(message.value(QStringLiteral("content")))},
          {QStringLiteral("tools"), QJsonArray{}},
          {QStringLiteral("status"), QStringLiteral("completed")}};
      const QJsonValue createdAt = message.value(QStringLiteral("createdAt"));
      if (createdAt.isString() && !createdAt.toString().isEmpty()) {
        normalized.insert(QStringLiteral("createdAt"), createdAt);
      }
      messages.append(normalized);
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
      const QJsonValue createdAt = message.value(QStringLiteral("createdAt"));
      if (createdAt.isString() && !createdAt.toString().isEmpty()) {
        normalized.insert(QStringLiteral("createdAt"), createdAt);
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

bool validModelValue(const QString &value) {
  if (value.isEmpty() || value.size() > 512) return false;
  for (const QChar character : value) {
    if (character.isSpace() || character.isNull() ||
        character.unicode() < 0x20) {
      return false;
    }
  }
  return true;
}

}  // namespace

AgentBridge::AgentBridge(
    const QString &piProgram,
    const KissWorkerStorage::StorageRoots &storageRoots, QObject *parent)
    : AgentBridge(piProgram, storageRoots, {}, parent) {}

AgentBridge::AgentBridge(const QString &piProgram,
                         const KissWorkerStorage::StorageRoots &storageRoots,
                         const PiLaunchOptions &launchOptions, QObject *parent)
    : QObject(parent),
      piProgram_(piProgram),
      storageRoots_(storageRoots),
      launchOptions_(launchOptions) {}

AgentBridge::~AgentBridge() {
  clearSession();
  if (process_) process_->stop();
}

QJsonObject AgentBridge::listSessions() const {
  QJsonArray sessions;
  QString error;
  if (!readSessionIndex(&sessions, &error)) {
    return {{QStringLiteral("ok"), false}, {QStringLiteral("error"), error}};
  }
  return {{QStringLiteral("ok"), true},
          {QStringLiteral("sessions"), sessions}};
}

QJsonObject AgentBridge::loadSettings() const {
  QJsonObject settings;
  QString error;
  if (!readSettings(&settings, &error)) {
    return {{QStringLiteral("ok"), false}, {QStringLiteral("error"), error}};
  }
  return {{QStringLiteral("ok"), true},
          {QStringLiteral("settings"), settings}};
}

bool AgentBridge::saveSettings(const QJsonObject &settings) {
  QString error;
  if (!validSettingsObject(settings)) {
    emitError({}, QStringLiteral("SETTINGS_STORAGE_ERROR"),
              QStringLiteral("App settings are invalid."));
    return false;
  }
  if (!writeSettings(settings, &error)) {
    emitError({}, QStringLiteral("SETTINGS_STORAGE_ERROR"), error);
    return false;
  }
  return true;
}

bool AgentBridge::saveSession(const QString &sessionId, const QString &title,
                              const QString &prompt,
                              const QString &folderPath) {
  QJsonArray sessions;
  QString error;
  if (!readSessionIndex(&sessions, &error)) {
    emitError({}, QStringLiteral("SESSION_STORAGE_ERROR"), error);
    return false;
  }

  const QFileInfo folderInfo(folderPath);
  const QString canonicalFolderPath = folderInfo.canonicalFilePath();
  if (!validTaskText(sessionId, kMaxSessionIdCharacters) ||
      !validTaskText(title, kMaxSessionTitleCharacters) ||
      !validTaskText(prompt, kMaxPromptCharacters) ||
      !folderInfo.isAbsolute() || !folderInfo.isDir() ||
      canonicalFolderPath.isEmpty() ||
      !validTaskText(canonicalFolderPath, kMaxSessionPathCharacters)) {
    emitError({}, QStringLiteral("INVALID_SESSION"),
              QStringLiteral("Session data is invalid."));
    return false;
  }

  QJsonArray updatedSessions;
  for (const QJsonValue &value : sessions) {
    if (value.toObject().value(QStringLiteral("id")).toString() != sessionId) {
      updatedSessions.append(value);
    }
  }
  updatedSessions.prepend(
      QJsonObject{{QStringLiteral("id"), sessionId},
                  {QStringLiteral("title"), title.trimmed()},
                  {QStringLiteral("prompt"), prompt},
                  {QStringLiteral("folderPath"), canonicalFolderPath},
                  {QStringLiteral("status"), QStringLiteral("recent")}});

  if (!writeSessionIndex(updatedSessions, &error)) {
    emitError({}, QStringLiteral("SESSION_STORAGE_ERROR"), error);
    return false;
  }
  return true;
}

bool AgentBridge::deleteSession(const QString &sessionId) {
  if (!validTaskText(sessionId, kMaxSessionIdCharacters) ||
      sessionId.contains(QLatin1Char('/')) ||
      sessionId.contains(QLatin1Char('\\'))) {
    emitError({}, QStringLiteral("INVALID_SESSION"),
              QStringLiteral("Session ID is invalid."));
    return false;
  }

  QJsonArray sessions;
  QString error;
  if (!readSessionIndex(&sessions, &error)) {
    emitError({}, QStringLiteral("SESSION_STORAGE_ERROR"), error);
    return false;
  }

  QJsonArray updatedSessions;
  bool found = false;
  for (const QJsonValue &value : sessions) {
    if (value.toObject().value(QStringLiteral("id")).toString() == sessionId) {
      found = true;
    } else {
      updatedSessions.append(value);
    }
  }
  if (!found) {
    emitError(sessionId, QStringLiteral("UNKNOWN_SESSION"),
              QStringLiteral("Session is not stored."));
    return false;
  }

  const QString piSessionFile = findPiSessionFile(sessionId);
  if (!writeSessionIndex(updatedSessions, &error)) {
    emitError({}, QStringLiteral("SESSION_STORAGE_ERROR"), error);
    return false;
  }

  if (!piSessionFile.isEmpty()) {
    QString pathInTrash;
    if (!QFile::moveToTrash(piSessionFile, &pathInTrash)) {
      QString rollbackError;
      if (!writeSessionIndex(sessions, &rollbackError)) {
        error = QStringLiteral("Cannot remove Pi session history, and the "
                              "session index rollback also failed.");
      } else {
        error = QStringLiteral("Cannot move Pi session history to Trash.");
      }
      emitError(sessionId, QStringLiteral("SESSION_DELETE_FAILED"), error);
      return false;
    }
  }

  if (sessionId == activeSessionId_) {
    const QString closedSessionId = activeSessionId_;
    stoppingIntentionally_ = true;
    clearSession();
    emit sessionClosed(closedSessionId);
  }

  return true;
}

void AgentBridge::openSession(const QString &projectPath,
                              const QString &requestedSessionId) {
  openSessionWithModel(projectPath, requestedSessionId, {}, {}, {});
}

void AgentBridge::openSessionWithModel(const QString &projectPath,
                                       const QString &requestedSessionId,
                                       const QString &provider,
                                       const QString &model,
                                       const QString &thinkingLevel) {
  PiLaunchOptions sessionOptions = launchOptions_;
  if (!provider.isEmpty() || !model.isEmpty()) {
    sessionOptions.provider = provider;
    sessionOptions.model = model;
  }
  if (!thinkingLevel.isEmpty()) sessionOptions.thinkingLevel = thinkingLevel;
  openSessionInternal(projectPath, requestedSessionId, sessionOptions);
}

void AgentBridge::openSessionInternal(const QString &projectPath,
                                      const QString &requestedSessionId,
                                      const PiLaunchOptions &sessionOptions) {
  if (!validTaskText(requestedSessionId, kMaxSessionIdCharacters) ||
      requestedSessionId.contains(QLatin1Char('/')) ||
      requestedSessionId.contains(QLatin1Char('\\'))) {
    emitError({}, QStringLiteral("INVALID_SESSION"),
              QStringLiteral("Session ID is invalid."));
    return;
  }

  const QFileInfo projectInfo(projectPath);
  const QString canonicalProjectPath = projectInfo.canonicalFilePath();
  if (!projectInfo.isAbsolute() || !projectInfo.isDir() ||
      canonicalProjectPath.isEmpty()) {
    emitError({}, QStringLiteral("INVALID_PROJECT"),
              QStringLiteral("Project directory is unavailable."));
    return;
  }

  if (process_ && process_->isRunning() && !activeSessionId_.isEmpty()) {
    if (activeProjectPath_ == canonicalProjectPath &&
        activeSessionId_ == requestedSessionId) {
      if (sessionReady_)
        emit sessionReady(activeSessionId_, activeProjectPath_, sessionHistory_);
      return;
    }

    const QString closedSessionId = activeSessionId_;
    stoppingIntentionally_ = true;
    clearSession();
    if (!closedSessionId.isEmpty()) emit sessionClosed(closedSessionId);
  } else if (!activeSessionId_.isEmpty()) {
    clearSession();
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
  activeSessionId_ = requestedSessionId;
  sessionHistory_ = {};
  sessionReady_ = false;
  stoppingIntentionally_ = false;

  QString processError;
  if (!ensureNodeProcess(&processError)) {
    emitError(activeSessionId_, QStringLiteral("PI_START_FAILED"),
              processError);
    clearSession();
    return;
  }

  QJsonObject command{{QStringLiteral("type"), QStringLiteral("open_session")},
                      {QStringLiteral("id"),
                       QStringLiteral("open-%1").arg(activeSessionId_)},
                      {QStringLiteral("projectPath"), canonicalProjectPath},
                      {QStringLiteral("sessionId"), activeSessionId_},
                      {QStringLiteral("agentDir"), agentDir},
                      {QStringLiteral("sessionDir"), sessionDir}};
  const QString sessionFile = findPiSessionFile(activeSessionId_);
  if (!sessionFile.isEmpty())
    command.insert(QStringLiteral("sessionFile"), sessionFile);
  if (!sessionOptions.provider.isEmpty())
    command.insert(QStringLiteral("provider"), sessionOptions.provider);
  if (!sessionOptions.model.isEmpty())
    command.insert(QStringLiteral("modelId"), sessionOptions.model);
  if (!sessionOptions.thinkingLevel.isEmpty())
    command.insert(QStringLiteral("thinkingLevel"), sessionOptions.thinkingLevel);

  if (!process_->send(command)) {
    emitError(activeSessionId_, QStringLiteral("PI_SESSION_OPEN_FAILED"),
              QStringLiteral("Pi Node sidecar did not accept the session."));
    stoppingIntentionally_ = true;
    clearSession();
  }
}

bool AgentBridge::prompt(const QString &sessionId, const QString &message,
                         const QString &turnId) {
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
  if (!turnId.isEmpty() &&
      (turnId.size() > kMaxSessionIdCharacters || !validModelValue(turnId))) {
    emitError(sessionId, QStringLiteral("INVALID_PROMPT"),
              QStringLiteral("Prompt turn ID is invalid."));
    return false;
  }
  const QString requestId =
      QStringLiteral("prompt-%1-%2").arg(sessionId).arg(++promptSequence_);
  QJsonObject command{{QStringLiteral("type"), QStringLiteral("prompt")},
                      {QStringLiteral("id"), requestId},
                      {QStringLiteral("sessionId"), sessionId},
                      {QStringLiteral("message"), message}};
  if (!turnId.isEmpty()) command.insert(QStringLiteral("turnId"), turnId);
  if (!process_->send(command)) {
    emitError(sessionId, QStringLiteral("PI_NOT_READY"),
              QStringLiteral("Pi process is not ready."));
    return false;
  }
  return true;
}

bool AgentBridge::setModel(const QString &sessionId, const QString &provider,
                           const QString &model) {
  if (!hasSession(sessionId)) {
    emitError(sessionId, QStringLiteral("UNKNOWN_SESSION"),
              QStringLiteral("Session is not open."));
    return false;
  }
  if (!validModelValue(provider) || !validModelValue(model)) {
    emitError(sessionId, QStringLiteral("INVALID_MODEL"),
              QStringLiteral("Pi provider or model is invalid."));
    return false;
  }
  if (!process_->send({{QStringLiteral("type"), QStringLiteral("set_model")},
                       {QStringLiteral("id"),
                        QStringLiteral("model-%1").arg(sessionId)},
                       {QStringLiteral("sessionId"), sessionId},
                       {QStringLiteral("provider"), provider},
                       {QStringLiteral("modelId"), model}})) {
    emitError(sessionId, QStringLiteral("PI_NOT_READY"),
              QStringLiteral("Pi did not accept the model change."));
    return false;
  }
  return true;
}

bool AgentBridge::setThinkingLevel(const QString &sessionId,
                                   const QString &level) {
  if (!hasSession(sessionId)) {
    emitError(sessionId, QStringLiteral("UNKNOWN_SESSION"),
              QStringLiteral("Session is not open."));
    return false;
  }
  if (!validModelValue(level)) {
    emitError(sessionId, QStringLiteral("INVALID_THINKING_LEVEL"),
              QStringLiteral("Pi thinking level is invalid."));
    return false;
  }
  if (!process_->send({{QStringLiteral("type"),
                        QStringLiteral("set_thinking_level")},
                       {QStringLiteral("id"),
                        QStringLiteral("thinking-%1").arg(sessionId)},
                       {QStringLiteral("sessionId"), sessionId},
                       {QStringLiteral("level"), level}})) {
    emitError(sessionId, QStringLiteral("PI_NOT_READY"),
              QStringLiteral("Pi did not accept the thinking change."));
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
  if (!process_->send({{QStringLiteral("type"), QStringLiteral("abort")},
                       {QStringLiteral("id"),
                        QStringLiteral("abort-%1").arg(sessionId)},
                       {QStringLiteral("sessionId"), sessionId}})) {
    emitError(sessionId, QStringLiteral("PI_NOT_READY"),
              QStringLiteral("Pi process is not ready."));
    return false;
  }
  return true;
}

void AgentBridge::close(const QString &sessionId) {
  // A view can unmount while its replacement is already opening. Ignore a
  // stale close so it cannot tear down the replacement session.
  if (sessionId.isEmpty() || sessionId != activeSessionId_) return;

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

void AgentBridge::getModelCatalog(const QString &requestId,
                                  const QString &providerId) {
  if (!validModelRequest(requestId) ||
      (!providerId.isEmpty() && !validModelProvider(providerId))) {
    emit modelResponse(requestId, {{QStringLiteral("success"), false},
                                   {QStringLiteral("error"),
                                    QStringLiteral("Model request is invalid.")}});
    return;
  }
  QJsonObject command{{QStringLiteral("type"), QStringLiteral("catalog")},
                      {QStringLiteral("scope"), QStringLiteral("model")},
                      {QStringLiteral("id"), requestId}};
  if (!providerId.isEmpty())
    command.insert(QStringLiteral("providerId"), providerId);
  sendNodeCommand(requestId, command);
}

void AgentBridge::addBuiltinProvider(const QString &requestId,
                                     const QString &providerId) {
  if (!validModelRequest(requestId) || !validModelProvider(providerId)) {
    emit modelResponse(requestId, {{QStringLiteral("success"), false},
                                   {QStringLiteral("error"),
                                    QStringLiteral("Pi 内置供应商 ID 无效。")}});
    return;
  }
  sendNodeCommand(
      requestId,
      {{QStringLiteral("type"), QStringLiteral("add_builtin_provider")},
       {QStringLiteral("scope"), QStringLiteral("model")},
       {QStringLiteral("id"), requestId},
       {QStringLiteral("providerId"), providerId}});
}

void AgentBridge::setProviderApiKey(const QString &requestId,
                                    const QString &providerId,
                                    const QString &apiKey) {
  if (!validModelRequest(requestId) || !validModelProvider(providerId) ||
      apiKey.isEmpty() || apiKey.size() > 8192 || apiKey.contains(QChar(0))) {
    emit modelResponse(requestId, {{QStringLiteral("success"), false},
                                   {QStringLiteral("error"),
                                    QStringLiteral("API Key 无效。")}});
    return;
  }
  sendNodeCommand(
      requestId,
      {{QStringLiteral("type"), QStringLiteral("set_api_key")},
       {QStringLiteral("scope"), QStringLiteral("model")},
       {QStringLiteral("id"), requestId},
       {QStringLiteral("providerId"), providerId},
       {QStringLiteral("apiKey"), apiKey}});
}

void AgentBridge::loginProvider(const QString &requestId,
                                const QString &providerId) {
  if (!validModelRequest(requestId) || !validModelProvider(providerId)) {
    emit modelResponse(requestId, {{QStringLiteral("success"), false},
                                   {QStringLiteral("error"),
                                    QStringLiteral("Pi provider 无效。")}});
    return;
  }
  sendNodeCommand(
      requestId,
      {{QStringLiteral("type"), QStringLiteral("login")},
       {QStringLiteral("scope"), QStringLiteral("model")},
       {QStringLiteral("id"), requestId},
       {QStringLiteral("providerId"), providerId}});
}

void AgentBridge::logoutProvider(const QString &requestId,
                                 const QString &providerId) {
  if (!validModelRequest(requestId) || !validModelProvider(providerId)) {
    emit modelResponse(requestId, {{QStringLiteral("success"), false},
                                   {QStringLiteral("error"),
                                    QStringLiteral("Pi provider 无效。")}});
    return;
  }
  sendNodeCommand(
      requestId,
      {{QStringLiteral("type"), QStringLiteral("logout")},
       {QStringLiteral("scope"), QStringLiteral("model")},
       {QStringLiteral("id"), requestId},
       {QStringLiteral("providerId"), providerId}});
}

void AgentBridge::saveCustomProvider(const QString &requestId,
                                     const QJsonObject &config) {
  if (!validModelRequest(requestId) || config.isEmpty() ||
      QJsonDocument(config).toJson(QJsonDocument::Compact).size() > 32 * 1024) {
    emit modelResponse(requestId, {{QStringLiteral("success"), false},
                                   {QStringLiteral("error"),
                                    QStringLiteral("自定义供应商配置无效。")}});
    return;
  }
  const QString providerId = config.value(QStringLiteral("providerId")).toString();
  if (!providerId.isEmpty() && !validModelProvider(providerId)) {
    emit modelResponse(requestId, {{QStringLiteral("success"), false},
                                   {QStringLiteral("error"),
                                    QStringLiteral("供应商 ID 无效。")}});
    return;
  }
  sendNodeCommand(
      requestId,
      {{QStringLiteral("type"), QStringLiteral("save_provider")},
       {QStringLiteral("scope"), QStringLiteral("model")},
       {QStringLiteral("id"), requestId},
       {QStringLiteral("config"), config}});
}

void AgentBridge::deleteCustomProvider(const QString &requestId,
                                       const QString &providerId) {
  if (!validModelRequest(requestId) || !validModelProvider(providerId)) {
    emit modelResponse(requestId, {{QStringLiteral("success"), false},
                                   {QStringLiteral("error"),
                                    QStringLiteral("供应商 ID 无效。")}});
    return;
  }
  sendNodeCommand(
      requestId,
      {{QStringLiteral("type"), QStringLiteral("delete_provider")},
       {QStringLiteral("scope"), QStringLiteral("model")},
       {QStringLiteral("id"), requestId},
       {QStringLiteral("providerId"), providerId}});
}

void AgentBridge::setProviderEnabled(const QString &requestId,
                                     const QString &providerId, bool enabled) {
  if (!validModelRequest(requestId) || !validModelProvider(providerId)) {
    emit modelResponse(requestId, {{QStringLiteral("success"), false},
                                   {QStringLiteral("error"),
                                    QStringLiteral("Pi provider ID 无效。")}});
    return;
  }
  sendNodeCommand(
      requestId,
      {{QStringLiteral("type"), QStringLiteral("set_provider_enabled")},
       {QStringLiteral("scope"), QStringLiteral("model")},
       {QStringLiteral("id"), requestId},
       {QStringLiteral("providerId"), providerId},
       {QStringLiteral("enabled"), enabled}});
}

void AgentBridge::setProviderOrder(const QString &requestId,
                                   const QJsonArray &providerIds) {
  QSet<QString> seen;
  if (!validModelRequest(requestId) || providerIds.size() > 1000) {
    emit modelResponse(requestId, {{QStringLiteral("success"), false},
                                   {QStringLiteral("error"),
                                    QStringLiteral("供应商排序无效。")}});
    return;
  }
  for (const QJsonValue &value : providerIds) {
    const QString providerId = value.toString();
    if (!value.isString() || !validModelProvider(providerId) ||
        seen.contains(providerId)) {
      emit modelResponse(requestId, {{QStringLiteral("success"), false},
                                     {QStringLiteral("error"),
                                      QStringLiteral("供应商排序无效。")}});
      return;
    }
    seen.insert(providerId);
  }
  sendNodeCommand(
      requestId,
      {{QStringLiteral("type"), QStringLiteral("set_provider_order")},
       {QStringLiteral("scope"), QStringLiteral("model")},
       {QStringLiteral("id"), requestId},
       {QStringLiteral("providerIds"), providerIds}});
}

void AgentBridge::saveModel(const QString &requestId,
                            const QJsonObject &config) {
  if (!validModelRequest(requestId) || config.isEmpty() ||
      QJsonDocument(config).toJson(QJsonDocument::Compact).size() > 32 * 1024) {
    emit modelResponse(requestId, {{QStringLiteral("success"), false},
                                   {QStringLiteral("error"),
                                    QStringLiteral("模型配置无效。")}});
    return;
  }
  const QString providerId = config.value(QStringLiteral("providerId")).toString();
  const QString modelId = config.value(QStringLiteral("modelId")).toString();
  if (!validModelProvider(providerId) || !validModelValue(modelId)) {
    emit modelResponse(requestId, {{QStringLiteral("success"), false},
                                   {QStringLiteral("error"),
                                    QStringLiteral("模型 ID 无效。")}});
    return;
  }
  sendNodeCommand(
      requestId,
      {{QStringLiteral("type"), QStringLiteral("save_model")},
       {QStringLiteral("scope"), QStringLiteral("model")},
       {QStringLiteral("id"), requestId},
       {QStringLiteral("config"), config}});
}

void AgentBridge::setModelEnabled(const QString &requestId,
                                  const QString &providerId,
                                  const QString &modelId, bool enabled) {
  if (!validModelRequest(requestId) || !validModelProvider(providerId) ||
      !validModelValue(modelId)) {
    emit modelResponse(requestId, {{QStringLiteral("success"), false},
                                   {QStringLiteral("error"),
                                    QStringLiteral("模型 ID 无效。")}});
    return;
  }
  sendNodeCommand(
      requestId,
      {{QStringLiteral("type"), QStringLiteral("set_model_enabled")},
       {QStringLiteral("scope"), QStringLiteral("model")},
       {QStringLiteral("id"), requestId},
       {QStringLiteral("providerId"), providerId},
       {QStringLiteral("modelId"), modelId},
       {QStringLiteral("enabled"), enabled}});
}

void AgentBridge::handleNodeObject(const QJsonObject &object) {
  const QString type = object.value(QStringLiteral("type")).toString();
  if (type == QStringLiteral("ready")) return;
  if (type == QStringLiteral("fatal")) {
    handleModelObject(object);
    return;
  }

  if (object.value(QStringLiteral("scope")).toString() ==
      QStringLiteral("model")) {
    handleModelObject(object);
    return;
  }

  if (type == QStringLiteral("session_ready")) {
    const QString sessionId = object.value(QStringLiteral("sessionId")).toString();
    if (sessionId.isEmpty() || sessionId != activeSessionId_) {
      emitError(activeSessionId_, QStringLiteral("SESSION_MISMATCH"),
                QStringLiteral("Pi Node sidecar returned an unexpected session."));
      stoppingIntentionally_ = true;
      clearSession();
      return;
    }
    const QJsonObject history =
        object.value(QStringLiteral("history")).toObject();
    if (!history.value(QStringLiteral("messages")).isArray()) {
      emitError(activeSessionId_, QStringLiteral("PI_SESSION_HISTORY_FAILED"),
                QStringLiteral("Pi returned invalid session history."));
      stoppingIntentionally_ = true;
      clearSession();
      return;
    }
    sessionHistory_ = historyFromPiMessages(
        history.value(QStringLiteral("messages")).toArray());
    sessionReady_ = true;
    emit sessionReady(activeSessionId_, activeProjectPath_, sessionHistory_);
    emit agentEvent(eventWithSession(QStringLiteral("session_ready"),
                                     activeSessionId_));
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
        return;
      }
      return;
    }
    if (command == QStringLiteral("open_session") &&
        !object.value(QStringLiteral("success")).toBool()) {
      emitError(activeSessionId_, QStringLiteral("PI_SESSION_OPEN_FAILED"),
                object.value(QStringLiteral("error")).toString());
      stoppingIntentionally_ = true;
      clearSession();
    } else if (command == QStringLiteral("prompt") &&
               !object.value(QStringLiteral("success")).toBool()) {
      QJsonObject event =
          eventWithSession(QStringLiteral("agent_error"), activeSessionId_);
      event.insert(QStringLiteral("code"), QStringLiteral("PI_AGENT_ERROR"));
      event.insert(QStringLiteral("message"),
                   object.value(QStringLiteral("error")).toString());
      emit agentEvent(event);
    }
    return;
  }

  if (activeSessionId_.isEmpty()) return;

  const QString eventSessionId =
      object.value(QStringLiteral("sessionId")).toString();
  if (!eventSessionId.isEmpty() && eventSessionId != activeSessionId_) return;

  const QString eventId = object.value(QStringLiteral("eventId")).toString();
  if (!eventId.isEmpty()) {
    if (seenAgentEventIds_.contains(eventId)) return;
    seenAgentEventIds_.insert(eventId);
  }

  if (type == QStringLiteral("agent_error")) {
    QJsonObject event = object;
    event.insert(QStringLiteral("sessionId"), activeSessionId_);
    emit agentEvent(event);
    return;
  }

  if (type == QStringLiteral("agent_start")) {
    currentTurnErrorReported_ = false;
    QJsonObject event =
        eventWithSession(QStringLiteral("agent_start"), activeSessionId_);
    copyEventIdentity(object, &event);
    emit agentEvent(event);
    return;
  }

  if (type == QStringLiteral("agent_end") ||
      type == QStringLiteral("agent_settled")) {
    QJsonObject event =
        eventWithSession(QStringLiteral("agent_end"), activeSessionId_);
    copyEventIdentity(object, &event);
    emit agentEvent(event);
    return;
  }

  if (type == QStringLiteral("assistant_message_end")) {
    const QString stopReason =
        object.value(QStringLiteral("stopReason")).toString();
    const QString errorMessage =
        object.value(QStringLiteral("errorMessage")).toString();
    if (stopReason == QStringLiteral("error") ||
        stopReason == QStringLiteral("aborted")) {
      if (!currentTurnErrorReported_) {
        currentTurnErrorReported_ = true;
        QJsonObject error =
            eventWithSession(QStringLiteral("agent_error"), activeSessionId_);
        copyEventIdentity(object, &error);
        error.insert(QStringLiteral("code"), QStringLiteral("PI_AGENT_ERROR"));
        error.insert(
            QStringLiteral("message"),
            errorMessage.isEmpty()
                ? QStringLiteral("Pi agent stopped with an error.")
                : errorMessage);
        emit agentEvent(error);
      }
      return;
    }

    QJsonObject finalEvent =
        eventWithSession(QStringLiteral("assistant_final"), activeSessionId_);
    copyEventIdentity(object, &finalEvent);
    finalEvent.insert(QStringLiteral("content"),
                     object.value(QStringLiteral("content")).toString());
    emit agentEvent(finalEvent);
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
      copyEventIdentity(object, &event);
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
    if (messageType == QStringLiteral("text_delta") ||
        messageType == QStringLiteral("thinking_delta")) {
      const QString delta =
          messageEvent.value(QStringLiteral("delta")).toString();
      if (!messageEvent.value(QStringLiteral("delta")).isString()) {
        emitError(activeSessionId_, QStringLiteral("PI_SIDECAR_INVALID_OUTPUT"),
                  QStringLiteral("Pi returned a text event without text."));
        return;
      }
      QJsonObject event =
          eventWithSession(messageType == QStringLiteral("thinking_delta")
                               ? QStringLiteral("thinking_delta")
                               : QStringLiteral("text_delta"),
                           activeSessionId_);
      copyEventIdentity(object, &event);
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
    copyEventIdentity(object, &event);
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
    copyEventIdentity(object, &event);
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

bool AgentBridge::ensureNodeProcess(QString *error) {
  QString agentDir;
  QString sessionDir;
  if (!ensurePrivateDirectories(&agentDir, &sessionDir, error)) return false;
  Q_UNUSED(sessionDir);

  if (!process_) {
    process_ = std::make_unique<PiControlProcess>(this);
    connect(process_.get(), &PiControlProcess::jsonObjectReceived, this,
            &AgentBridge::handleNodeObject);
    connect(process_.get(), &PiControlProcess::parserError, this,
            &AgentBridge::handleParserError);
    connect(process_.get(), &PiControlProcess::processError, this,
            &AgentBridge::handleProcessError);
    connect(process_.get(), &PiControlProcess::processFinished, this,
            &AgentBridge::handleProcessFinished);
  }
  if (process_->isRunning()) return true;
  return process_->start(piProgram_, agentDir, error);
}

void AgentBridge::sendNodeCommand(const QString &requestId,
                                  const QJsonObject &command) {
  QString error;
  if (!ensureNodeProcess(&error) || !process_->send(command)) {
    emit modelResponse(
        requestId,
        {{QStringLiteral("success"), false},
         {QStringLiteral("error"), error.isEmpty()
                                        ? QStringLiteral("Pi Node sidecar 不可用。")
                                        : error}});
  }
}

bool AgentBridge::validModelRequest(const QString &requestId) const {
  return !requestId.isEmpty() && requestId.size() <= 128 &&
         validModelValue(requestId);
}

bool AgentBridge::validModelProvider(const QString &providerId) const {
  return validModelValue(providerId);
}

QString AgentBridge::settingsPath() const {
  return QDir(storageRoots_.uiConfigurationRoot)
      .filePath(QStringLiteral("settings.jsonc"));
}

bool AgentBridge::readSettings(QJsonObject *settings, QString *error) const {
  if (!settings || storageRoots_.uiConfigurationRoot.isEmpty() ||
      !QFileInfo(storageRoots_.uiConfigurationRoot).isAbsolute() ||
      !QDir().mkpath(storageRoots_.uiConfigurationRoot) ||
      !QFileInfo(storageRoots_.uiConfigurationRoot).isDir() ||
      !QFile::setPermissions(
          storageRoots_.uiConfigurationRoot,
          QFile::ReadOwner | QFile::WriteOwner | QFile::ExeOwner)) {
    if (error)
      *error = QStringLiteral("Settings configuration root is unavailable.");
    return false;
  }

  QFile file(settingsPath());
  if (!file.exists()) {
    *settings = {};
    return true;
  }
  if (QFileInfo(settingsPath()).isSymLink() ||
      !file.open(QIODevice::ReadOnly)) {
    if (error) *error = QStringLiteral("Cannot read app settings.");
    return false;
  }

  QJsonDocument document;
  if (!KissWorkerJsonc::parse(file.readAll(), &document, error) ||
      !document.isObject()) {
    if (error) *error = QStringLiteral("App settings are invalid.");
    return false;
  }

  const QJsonObject root = document.object();
  const QJsonValue storedSettings = root.value(QStringLiteral("settings"));
  if (root.value(QStringLiteral("version")).toInt() !=
          kCurrentSettingsVersion ||
      !storedSettings.isObject() ||
      !validSettingsObject(storedSettings.toObject())) {
    if (error) *error = QStringLiteral("App settings are invalid.");
    return false;
  }
  *settings = storedSettings.toObject();
  return true;
}

bool AgentBridge::writeSettings(const QJsonObject &settings,
                                QString *error) const {
  if (!validSettingsObject(settings) ||
      storageRoots_.uiConfigurationRoot.isEmpty() ||
      !QFileInfo(storageRoots_.uiConfigurationRoot).isAbsolute() ||
      !QDir().mkpath(storageRoots_.uiConfigurationRoot) ||
      !QFileInfo(storageRoots_.uiConfigurationRoot).isDir() ||
      !QFile::setPermissions(
          storageRoots_.uiConfigurationRoot,
          QFile::ReadOwner | QFile::WriteOwner | QFile::ExeOwner)) {
    if (error)
      *error = QStringLiteral("Settings configuration root is unavailable.");
    return false;
  }

  QFileInfo settingsInfo(settingsPath());
  if (settingsInfo.isSymLink()) {
    if (error) *error = QStringLiteral("App settings file is a symlink.");
    return false;
  }
  if (settingsInfo.exists()) {
    QJsonObject existing;
    if (!readSettings(&existing, error)) return false;
  }

  const QJsonObject root{{QStringLiteral("version"), kCurrentSettingsVersion},
                         {QStringLiteral("settings"), settings}};
  const QByteArray contents = KissWorkerJsonc::toJsonc(QJsonDocument(root));
  QSaveFile file(settingsPath());
  if (!file.open(QIODevice::WriteOnly) || file.write(contents) != contents.size() ||
      !file.commit()) {
    if (error) *error = QStringLiteral("Cannot write app settings.");
    return false;
  }
  QFile::setPermissions(settingsPath(), QFile::ReadOwner | QFile::WriteOwner);
  return true;
}

void AgentBridge::handleModelObject(const QJsonObject &object) {
  const QString type = object.value(QStringLiteral("type")).toString();
  if (type == QStringLiteral("response")) {
    emit modelResponse(object.value(QStringLiteral("id")).toString(), object);
    return;
  }
  if (type == QStringLiteral("fatal")) {
    emit modelResponse(
        {}, {{QStringLiteral("success"), false},
            {QStringLiteral("error"),
             QStringLiteral("Pi SDK 不可用，请确认已安装 Node 版 Pi。")}});
    return;
  }
  if (type == QStringLiteral("auth_event")) {
    const QJsonObject event = object.value(QStringLiteral("event")).toObject();
    if (event.value(QStringLiteral("type")).toString() ==
            QStringLiteral("auth_url") ||
        event.value(QStringLiteral("type")).toString() ==
            QStringLiteral("device_code")) {
      const QString rawUrl = event.value(QStringLiteral("url")).toString(
          event.value(QStringLiteral("verificationUri")).toString());
      const QUrl url(rawUrl);
      if (url.isValid() && (url.scheme() == QStringLiteral("https") ||
                            url.scheme() == QStringLiteral("http")) &&
          !url.host().isEmpty()) {
        QDesktopServices::openUrl(url);
      }
    }
    emit modelAuthEvent(object.value(QStringLiteral("requestId")).toString(),
                        event);
    return;
  }
  if (type != QStringLiteral("auth_prompt")) return;

  const QString requestId = object.value(QStringLiteral("requestId")).toString();
  const QString promptId = object.value(QStringLiteral("promptId")).toString();
  const QJsonObject prompt = object.value(QStringLiteral("prompt")).toObject();
  if (promptId.isEmpty()) return;

  bool accepted = false;
  QString value;
  const QString promptType = prompt.value(QStringLiteral("type")).toString();
  const QString message = prompt.value(QStringLiteral("message")).toString();
  if (promptType == QStringLiteral("select")) {
    QStringList labels;
    QStringList ids;
    for (const QJsonValue &optionValue :
         prompt.value(QStringLiteral("options")).toArray()) {
      const QJsonObject option = optionValue.toObject();
      ids << option.value(QStringLiteral("id")).toString();
      labels << option.value(QStringLiteral("label")).toString();
    }
    if (!labels.isEmpty()) {
      const QString selected = QInputDialog::getItem(
          nullptr, QStringLiteral("Pi 登录"), message, labels, 0, false,
          &accepted);
      if (accepted) value = ids.value(labels.indexOf(selected));
    }
  } else {
    const QLineEdit::EchoMode echo =
        promptType == QStringLiteral("secret") ? QLineEdit::Password
                                                 : QLineEdit::Normal;
    value = QInputDialog::getText(nullptr, QStringLiteral("Pi 登录"), message,
                                  echo, {}, &accepted);
  }
  if (process_) {
    process_->send({{QStringLiteral("type"),
                     QStringLiteral("auth_prompt_response")},
                    {QStringLiteral("promptId"), promptId},
                    {QStringLiteral("value"), accepted ? value : QString()},
                    {QStringLiteral("cancelled"), !accepted}});
  }
  emit modelAuthEvent(requestId,
                      {{QStringLiteral("type"), QStringLiteral("prompt")},
                       {QStringLiteral("message"), message}});
}

void AgentBridge::handleParserError(const QString &message) {
  emitError(activeSessionId_, QStringLiteral("PI_SIDECAR_INVALID_OUTPUT"),
            message);
}

void AgentBridge::handleProcessError(const QString &message) {
  if (stoppingIntentionally_) return;
  Q_UNUSED(message);
  emitError(activeSessionId_, QStringLiteral("PI_NODE_PROCESS_ERROR"),
            QStringLiteral("Pi Node sidecar failed to start or communicate."));
  emit modelResponse(
      {}, {{QStringLiteral("success"), false},
          {QStringLiteral("error"), QStringLiteral("Pi Node sidecar 已停止。")}});
}

void AgentBridge::handleProcessFinished(int exitCode,
                                        QProcess::ExitStatus status) {
  Q_UNUSED(status);
  if (stoppingIntentionally_) return;
  if (!activeSessionId_.isEmpty() && !sessionReady_) {
    emitError(activeSessionId_, QStringLiteral("PI_SESSION_NOT_READY"),
              QStringLiteral("Pi Node sidecar did not open the requested session."));
  } else if (!activeSessionId_.isEmpty() && exitCode != 0) {
    emitError(activeSessionId_, QStringLiteral("PI_NODE_PROCESS_EXITED"),
              QStringLiteral("Pi Node sidecar exited unexpectedly."));
  }
  if (exitCode != 0) {
    emit modelResponse(
        {}, {{QStringLiteral("success"), false},
            {QStringLiteral("error"), QStringLiteral("Pi Node sidecar 已停止。")}});
  }
}

bool AgentBridge::hasSession(const QString &sessionId) const {
  return process_ && process_->isRunning() && sessionReady_ &&
         !activeSessionId_.isEmpty() && sessionId == activeSessionId_;
}

bool AgentBridge::ensurePrivateDirectories(QString *agentDir,
                                           QString *sessionDir,
                                           QString *error) const {
  const QStringList rootPaths = {
      storageRoots_.uiConfigurationRoot,
      storageRoots_.uiDataRoot,
      storageRoots_.piConfigurationRoot,
      storageRoots_.piDataRoot,
  };
  QStringList canonicalRootPaths;
  for (const QString &rootPath : rootPaths) {
    if (rootPath.isEmpty() || !QFileInfo(rootPath).isAbsolute() ||
        !QDir().mkpath(rootPath)) {
      if (error)
        *error = QStringLiteral("Private storage roots are unavailable.");
      return false;
    }
    const QString canonicalRootPath = QFileInfo(rootPath).canonicalFilePath();
    if (canonicalRootPath.isEmpty()) {
      if (error) *error = QStringLiteral("Private storage roots are invalid.");
      return false;
    }
    canonicalRootPaths.append(canonicalRootPath);
  }

  QSet<QString> uniqueRootPaths;
  for (const QString &rootPath : canonicalRootPaths) {
    uniqueRootPaths.insert(rootPath);
  }
  if (uniqueRootPaths.size() != canonicalRootPaths.size()) {
    if (error) *error = QStringLiteral("Private storage roots must be distinct.");
    return false;
  }

  const QFile::Permissions privatePermissions =
      QFile::ReadOwner | QFile::WriteOwner | QFile::ExeOwner;
  for (const QString &rootPath : canonicalRootPaths) {
    if (!QFile::setPermissions(rootPath, privatePermissions)) {
      if (error)
        *error = QStringLiteral("Cannot secure private storage roots.");
      return false;
    }
  }

  *agentDir = canonicalRootPaths.at(2);
  *sessionDir = canonicalRootPaths.at(3);
  return true;
}

void AgentBridge::emitError(const QString &sessionId, const QString &code,
                            const QString &message) {
  emit agentError(sessionId, code, message);
}

void AgentBridge::clearSession() {
  if (process_ && process_->isRunning() && !activeSessionId_.isEmpty()) {
    process_->send({{QStringLiteral("type"), QStringLiteral("close_session")},
                    {QStringLiteral("id"),
                     QStringLiteral("close-%1").arg(activeSessionId_)},
                    {QStringLiteral("sessionId"), activeSessionId_}});
  }
  activeSessionId_.clear();
  activeProjectPath_.clear();
  sessionHistory_ = {};
  sessionReady_ = false;
  currentTurnErrorReported_ = false;
  seenAgentEventIds_.clear();
}

QString AgentBridge::sessionIndexPath() const {
  return QDir(storageRoots_.uiDataRoot).filePath(QStringLiteral("tasks.jsonc"));
}

QString AgentBridge::findPiSessionFile(const QString &sessionId) const {
  const QFileInfo rootInfo(storageRoots_.piDataRoot);
  if (!rootInfo.isAbsolute() || !rootInfo.isDir()) return {};

  const QString canonicalRoot = rootInfo.canonicalFilePath();
  if (canonicalRoot.isEmpty()) return {};

  QDirIterator iterator(canonicalRoot, {QStringLiteral("*.jsonl")},
                        QDir::Files | QDir::NoDotAndDotDot,
                        QDirIterator::Subdirectories);
  const QDir rootDirectory(canonicalRoot);
  while (iterator.hasNext()) {
    const QString path = iterator.next();
    const QFileInfo fileInfo(path);
    if (fileInfo.isSymLink()) continue;
    const QString canonicalPath = fileInfo.canonicalFilePath();
    if (canonicalPath.isEmpty()) continue;
    const QString relativePath = rootDirectory.relativeFilePath(canonicalPath);
    if (relativePath == QStringLiteral("..") ||
        relativePath.startsWith(QStringLiteral("../")) ||
        relativePath.startsWith(QStringLiteral("..\\")) ||
        QDir::isAbsolutePath(relativePath)) {
      continue;
    }

    QFile file(canonicalPath);
    if (!file.open(QIODevice::ReadOnly)) continue;
    QJsonParseError parseError;
    const QJsonDocument header =
        QJsonDocument::fromJson(file.readLine(kMaxPiSessionHeaderBytes),
                                &parseError);
    if (parseError.error != QJsonParseError::NoError || !header.isObject()) {
      continue;
    }
    const QJsonObject headerObject = header.object();
    if (headerObject.value(QStringLiteral("type")).toString() ==
            QStringLiteral("session") &&
        headerObject.value(QStringLiteral("id")).toString() == sessionId) {
      return canonicalPath;
    }
  }
  return {};
}

QString AgentBridge::suggestNewSessionFolder() const {
  const QString fallback =
      QDir(QDir::homePath()).filePath(QStringLiteral("Documents/KissWorker"));

  QJsonArray sessions;
  QString error;
  // The session index is the source of truth for creation recency. This
  // read-only lookup deliberately does not mutate order when opening a chat
  // or sending a message.
  if (!readSessionIndex(&sessions, &error)) return fallback;

  for (const QJsonValue &value : sessions) {
    const QString folderPath =
        value.toObject().value(QStringLiteral("folderPath")).toString();
    const QFileInfo folderInfo(folderPath);
    if (folderInfo.isDir()) return folderInfo.canonicalFilePath();
  }
  return fallback;
}

bool AgentBridge::readSessionIndex(QJsonArray *sessions, QString *error) const {
  if (!sessions || storageRoots_.uiDataRoot.isEmpty() ||
      !QFileInfo(storageRoots_.uiDataRoot).isAbsolute() ||
      !QDir().mkpath(storageRoots_.uiDataRoot) ||
      !QFileInfo(storageRoots_.uiDataRoot).isDir()) {
    if (error) *error = QStringLiteral("Session data root is unavailable.");
    return false;
  }

  QFile file(sessionIndexPath());
  if (!file.exists()) {
    *sessions = {};
    return true;
  }
  if (!file.open(QIODevice::ReadOnly)) {
    if (error) *error = QStringLiteral("Cannot read session index.");
    return false;
  }

  QJsonDocument document;
  if (!KissWorkerJsonc::parse(file.readAll(), &document, error) ||
      !document.isObject()) {
    if (error) *error = QStringLiteral("Session index is invalid.");
    return false;
  }

  const QJsonObject root = document.object();
  const QJsonValue sessionValue = root.contains(QStringLiteral("sessions"))
                                      ? root.value(QStringLiteral("sessions"))
                                      : root.value(QStringLiteral("tasks"));
  if (root.value(QStringLiteral("version")).toInt() !=
          kCurrentSessionIndexVersion ||
      !sessionValue.isArray()) {
    if (error) *error = QStringLiteral("Session index is invalid.");
    return false;
  }

  QSet<QString> sessionIds;
  const QJsonArray storedSessions = sessionValue.toArray();
  for (const QJsonValue &value : storedSessions) {
    if (!value.isObject() || !validSessionObject(value.toObject())) {
      if (error) *error = QStringLiteral("Session index is invalid.");
      return false;
    }
    const QString id = value.toObject().value(QStringLiteral("id")).toString();
    if (sessionIds.contains(id)) {
      if (error) *error = QStringLiteral("Session index is invalid.");
      return false;
    }
    sessionIds.insert(id);
  }

  *sessions = storedSessions;
  return true;
}

bool AgentBridge::writeSessionIndex(const QJsonArray &sessions,
                                    QString *error) const {
  if (!QDir().mkpath(storageRoots_.uiDataRoot)) {
    if (error) *error = QStringLiteral("Session data root is unavailable.");
    return false;
  }

  const QJsonObject root{{QStringLiteral("version"), 1},
                         {QStringLiteral("sessions"), sessions}};
  const QByteArray contents = KissWorkerJsonc::toJsonc(QJsonDocument(root));
  QSaveFile file(sessionIndexPath());
  if (!file.open(QIODevice::WriteOnly) || file.write(contents) != contents.size() ||
      !file.commit()) {
    if (error) *error = QStringLiteral("Cannot write session index.");
    return false;
  }
  QFile::setPermissions(sessionIndexPath(),
                        QFile::ReadOwner | QFile::WriteOwner);
  return true;
}
