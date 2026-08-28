#include "PiProcess.h"

#include <QDir>
#include <QFileInfo>
#include <QJsonArray>
#include <QJsonDocument>
#include <QJsonParseError>
#include <QProcessEnvironment>
#include <QSaveFile>
#include <QUrl>

#include "JsonLineParser.h"

namespace {

QProcessEnvironment createPrivateEnvironment(const QString &agentDir,
                                             const QString &sessionDir,
                                             const PiLaunchOptions &options) {
  QProcessEnvironment environment;

  const QStringList inheritedNames = {
      QStringLiteral("PATH"),  QStringLiteral("LANG"),
      QStringLiteral("LC_ALL"), QStringLiteral("LC_CTYPE"),
      QStringLiteral("TMPDIR"), QStringLiteral("TERM"),
  };
  const QProcessEnvironment system = QProcessEnvironment::systemEnvironment();
  for (const QString &name : inheritedNames) {
    if (system.contains(name)) environment.insert(name, system.value(name));
  }

  environment.insert(QStringLiteral("HOME"), agentDir);
  environment.insert(QStringLiteral("PI_CODING_AGENT_DIR"), agentDir);
  environment.insert(QStringLiteral("PI_CODING_AGENT_SESSION_DIR"),
                     sessionDir);
  if (!options.apiKey.isEmpty()) {
    environment.insert(QStringLiteral("KISS_WORKER_PI_API_KEY"),
                       options.apiKey);
    if (options.provider == QStringLiteral("openrouter")) {
      environment.insert(QStringLiteral("OPENROUTER_API_KEY"),
                         options.apiKey);
    }
  }
  return environment;
}

bool isValidOptionValue(const QString &value) {
  if (value.isEmpty() || value.size() > 256) return false;
  for (const QChar character : value) {
    if (character.isSpace() || character.isNull() ||
        character.unicode() < 0x20) {
      return false;
    }
  }
  return true;
}

bool isValidThinkingLevel(const QString &value) {
  return value.isEmpty() || value == QStringLiteral("off") ||
         value == QStringLiteral("minimal") || value == QStringLiteral("low") ||
         value == QStringLiteral("medium") || value == QStringLiteral("high") ||
         value == QStringLiteral("xhigh") || value == QStringLiteral("max");
}

bool isValidBaseUrl(const QString &value) {
  if (value.isEmpty()) return true;
  const QUrl url(value);
  return url.isValid() && (url.scheme() == QStringLiteral("http") ||
                           url.scheme() == QStringLiteral("https")) &&
         !url.host().isEmpty() && url.userInfo().isEmpty();
}

bool writeCustomModelConfig(const QString &agentDir,
                            const PiLaunchOptions &options,
                            QString *resolvedApiKey, QString *error) {
  if (resolvedApiKey) resolvedApiKey->clear();
  if (options.baseUrl.isEmpty()) return true;
  if (options.provider.isEmpty() || options.model.isEmpty()) {
    if (error)
      *error = QStringLiteral("Custom provider requires both provider and model");
    return false;
  }

  const QString configPath =
      QDir(agentDir).filePath(QStringLiteral("models.json"));
  QJsonObject root;
  QFile existing(configPath);
  if (existing.exists()) {
    if (!existing.open(QIODevice::ReadOnly)) {
      if (error) *error = QStringLiteral("Cannot read Pi model configuration");
      return false;
    }
    QJsonParseError parseError;
    const QJsonDocument document =
        QJsonDocument::fromJson(existing.readAll(), &parseError);
    if (parseError.error != QJsonParseError::NoError || !document.isObject()) {
      if (error) *error = QStringLiteral("Pi model configuration is invalid");
      return false;
    }
    root = document.object();
  }

  QJsonObject providers = root.value(QStringLiteral("providers")).toObject();
  QJsonObject provider = providers.value(options.provider).toObject();
  provider.insert(QStringLiteral("baseUrl"), options.baseUrl);
  provider.insert(QStringLiteral("api"), QStringLiteral("openai-responses"));
  if (!options.apiKey.isEmpty()) {
    provider.insert(QStringLiteral("apiKey"),
                   QStringLiteral("$KISS_WORKER_PI_API_KEY"));
    if (resolvedApiKey) *resolvedApiKey = options.apiKey;
  } else {
    const QString persistedApiKey =
        provider.value(QStringLiteral("apiKey")).toString();
    if (persistedApiKey.isEmpty() ||
        persistedApiKey.startsWith(QLatin1Char('$'))) {
      provider.remove(QStringLiteral("apiKey"));
    } else if (resolvedApiKey) {
      *resolvedApiKey = persistedApiKey;
    }
  }

  QJsonArray models = provider.value(QStringLiteral("models")).toArray();
  QJsonObject model;
  for (const QJsonValue &value : models) {
    const QJsonObject candidate = value.toObject();
    if (candidate.value(QStringLiteral("id")).toString() == options.model) {
      model = candidate;
      break;
    }
  }
  model.insert(QStringLiteral("id"), options.model);
  model.insert(QStringLiteral("name"), options.model);
  model.insert(QStringLiteral("api"), QStringLiteral("openai-responses"));
  model.insert(QStringLiteral("reasoning"), true);
  model.insert(
      QStringLiteral("thinkingLevelMap"),
      QJsonObject{
          {QStringLiteral("off"), QJsonValue(QJsonValue::Null)},
          {QStringLiteral("minimal"), QStringLiteral("minimal")},
          {QStringLiteral("low"), QStringLiteral("low")},
          {QStringLiteral("medium"), QStringLiteral("medium")},
          {QStringLiteral("high"), QStringLiteral("high")},
          {QStringLiteral("xhigh"), QStringLiteral("xhigh")},
          {QStringLiteral("max"), QStringLiteral("max")}});

  bool replaced = false;
  for (int index = 0; index < models.size(); ++index) {
    if (models.at(index).toObject().value(QStringLiteral("id")).toString() ==
        options.model) {
      models.replace(index, model);
      replaced = true;
      break;
    }
  }
  if (!replaced) models.append(model);
  provider.insert(QStringLiteral("models"), models);
  providers.insert(options.provider, provider);
  root.insert(QStringLiteral("providers"), providers);

  const QByteArray contents =
      QJsonDocument(root).toJson(QJsonDocument::Indented);
  QSaveFile saved(configPath);
  if (!saved.open(QIODevice::WriteOnly) || saved.write(contents) != contents.size() ||
      !saved.commit()) {
    if (error) *error = QStringLiteral("Cannot write Pi model configuration");
    return false;
  }
  QFile::setPermissions(configPath, QFileDevice::ReadOwner |
                                      QFileDevice::WriteOwner);
  return true;
}

}  // namespace

PiProcess::PiProcess(QObject *parent) : QObject(parent) {
  connect(&process_, &QProcess::readyReadStandardOutput, this,
          &PiProcess::handleStandardOutput);
  connect(&process_, &QProcess::errorOccurred, this,
          &PiProcess::handleProcessError);
  connect(&process_, &QProcess::finished, this,
          &PiProcess::handleProcessFinished);
}

PiProcess::~PiProcess() = default;

bool PiProcess::start(const QString &program, const QString &projectPath,
                      const QString &agentDir, const QString &sessionDir,
                      QString *error, const QString &sessionId,
                      const PiLaunchOptions &options) {
  if (isRunning()) {
    setError(error, QStringLiteral("Pi process is already running"));
    return false;
  }

  const QFileInfo programInfo(program);
  if (program.isEmpty() || !programInfo.isAbsolute() ||
      !programInfo.isFile() || !programInfo.isExecutable()) {
    setError(error, QStringLiteral("Pi executable must be an absolute executable path"));
    return false;
  }
  if (!validateDirectory(projectPath, QStringLiteral("project"), error) ||
      !validateDirectory(agentDir, QStringLiteral("agent data"), error) ||
      !validateDirectory(sessionDir, QStringLiteral("session"), error)) {
    return false;
  }
  if ((!options.provider.isEmpty() && !isValidOptionValue(options.provider)) ||
      (!options.model.isEmpty() && !isValidOptionValue(options.model))) {
    setError(error, QStringLiteral("Invalid Pi provider or model option"));
    return false;
  }
  if (!isValidThinkingLevel(options.thinkingLevel)) {
    setError(error, QStringLiteral("Invalid Pi thinking level"));
    return false;
  }
  if (!isValidBaseUrl(options.baseUrl)) {
    setError(error, QStringLiteral("Invalid Pi base URL"));
    return false;
  }

  const QString absoluteProjectPath = QFileInfo(projectPath).canonicalFilePath();
  const QString absoluteAgentDir = QFileInfo(agentDir).canonicalFilePath();
  const QString absoluteSessionDir = QFileInfo(sessionDir).canonicalFilePath();

  parser_ = std::make_unique<JsonLineParser>(
      [this](const QJsonObject &object) { emit jsonObjectReceived(object); },
      [this](const QString &message) { emit parserError(message); });

  process_.setProgram(program);
  QStringList arguments = {QStringLiteral("--mode"), QStringLiteral("rpc"),
                           QStringLiteral("--session-dir"), absoluteSessionDir};
  if (!sessionId.isEmpty()) {
    arguments << QStringLiteral("--session-id") << sessionId;
  }
  if (!options.provider.isEmpty()) {
    arguments << QStringLiteral("--provider") << options.provider;
  }
  if (!options.model.isEmpty()) {
    arguments << QStringLiteral("--model") << options.model;
  }
  if (!options.thinkingLevel.isEmpty()) {
    arguments << QStringLiteral("--thinking") << options.thinkingLevel;
  }
  process_.setArguments(arguments);
  process_.setWorkingDirectory(absoluteProjectPath);
  process_.setProcessChannelMode(QProcess::SeparateChannels);
  QString configuredApiKey;
  if (!writeCustomModelConfig(absoluteAgentDir, options, &configuredApiKey,
                              error)) {
    return false;
  }
  PiLaunchOptions effectiveOptions = options;
  if (effectiveOptions.apiKey.isEmpty()) {
    effectiveOptions.apiKey = configuredApiKey;
  }
  process_.setProcessEnvironment(createPrivateEnvironment(
      absoluteAgentDir, absoluteSessionDir, effectiveOptions));
  process_.start();
  return true;
}

bool PiProcess::prompt(const QString &message) {
  if (!isRunning() || message.trimmed().isEmpty()) return false;

  return sendCommand({{"type", QStringLiteral("prompt")},
                      {"message", message}});
}

bool PiProcess::getMessages() {
  return isRunning() && sendCommand({{"type", QStringLiteral("get_messages")}});
}

bool PiProcess::setModel(const QString &provider, const QString &model) {
  if (!isRunning() || provider.isEmpty() || model.isEmpty()) return false;
  return sendCommand({{"type", QStringLiteral("set_model")},
                      {"provider", provider},
                      {"modelId", model}});
}

bool PiProcess::setThinkingLevel(const QString &level) {
  if (!isRunning() || level.isEmpty()) return false;
  return sendCommand({{"type", QStringLiteral("set_thinking_level")},
                      {"level", level}});
}

bool PiProcess::abort() {
  return isRunning() && sendCommand({{"type", QStringLiteral("abort")}});
}

void PiProcess::stop() {
  if (!isRunning()) return;

  process_.closeWriteChannel();
  if (!process_.waitForFinished(1000)) {
    process_.terminate();
    if (!process_.waitForFinished(1000)) process_.kill();
  }
}

bool PiProcess::isRunning() const {
  return process_.state() != QProcess::NotRunning;
}

void PiProcess::handleStandardOutput() {
  if (parser_) parser_->feed(process_.readAllStandardOutput());
}

void PiProcess::handleProcessError(QProcess::ProcessError error) {
  Q_UNUSED(error);
  emit processError(process_.errorString());
}

void PiProcess::handleProcessFinished(int exitCode,
                                      QProcess::ExitStatus status) {
  if (parser_) parser_->finish();
  emit processFinished(exitCode, status);
}

bool PiProcess::sendCommand(const QJsonObject &command) {
  const QByteArray line =
      QJsonDocument(command).toJson(QJsonDocument::Compact) + '\n';
  return process_.write(line) == line.size() && process_.waitForBytesWritten(1000);
}

bool PiProcess::validateDirectory(const QString &path, const QString &label,
                                  QString *error) const {
  const QFileInfo info(path);
  if (path.isEmpty() || !info.isAbsolute() || !info.isDir() ||
      info.canonicalFilePath().isEmpty()) {
    setError(error, QStringLiteral("Invalid %1 directory").arg(label));
    return false;
  }
  return true;
}

void PiProcess::setError(QString *error, const QString &message) const {
  if (error) *error = message;
}
