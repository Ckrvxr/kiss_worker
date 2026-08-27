#pragma once

#include <memory>

#include <QJsonObject>
#include <QObject>
#include <QProcess>

class JsonLineParser;

struct PiLaunchOptions {
  QString provider;
  QString model;
  QString apiKey;
  QString baseUrl;
  QString thinkingLevel;
};

class PiProcess : public QObject {
  Q_OBJECT

 public:
  explicit PiProcess(QObject *parent = nullptr);
  ~PiProcess() override;

  bool start(const QString &program, const QString &projectPath,
             const QString &agentDir, const QString &sessionDir,
             QString *error = nullptr, const QString &sessionId = {},
             const PiLaunchOptions &options = {});
  bool prompt(const QString &message);
  bool getMessages();
  bool setModel(const QString &provider, const QString &model);
  bool setThinkingLevel(const QString &level);
  bool abort();
  void stop();
  bool isRunning() const;

 signals:
  void jsonObjectReceived(const QJsonObject &object);
  void parserError(const QString &message);
  void processError(const QString &message);
  void processFinished(int exitCode, QProcess::ExitStatus status);

 private slots:
  void handleStandardOutput();
  void handleProcessError(QProcess::ProcessError error);
  void handleProcessFinished(int exitCode, QProcess::ExitStatus status);

 private:
  bool sendCommand(const QJsonObject &command);
  bool validateDirectory(const QString &path, const QString &label,
                         QString *error) const;
  void setError(QString *error, const QString &message) const;

  QProcess process_;
  std::unique_ptr<JsonLineParser> parser_;
};
