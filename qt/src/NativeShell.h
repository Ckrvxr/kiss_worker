#pragma once

#include <QObject>
#include <QString>
#include <QWidget>

class NativeShell : public QObject {
  Q_OBJECT
  Q_PROPERTY(QString bootstrapToken READ getBootstrapToken WRITE setBootstrapToken NOTIFY bootstrapTokenChanged)

 public:
  explicit NativeShell(QString bootstrapToken, QWidget *parentWindow = nullptr,
                       QObject *parent = nullptr);

  void setBootstrapToken(const QString &token);
  void configureWindowChrome();

 public slots:
  QString getBootstrapToken() const;
  QString pickProjectDirectory();
  bool openUserSkillsDirectory();
  bool openApplicationSkillsDirectory();
  void beginWindowMove();
  void minimizeWindow();
  void hideWindow();
  void applyStartupWindowMode(const QString &mode);
  void saveWindowState() const;
  void quitApp();

 signals:
  void bootstrapTokenChanged(const QString &token);
  void quitRequested();

 private:
  QString m_bootstrapToken;
  QWidget *m_parentWindow;
};
