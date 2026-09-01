#pragma once

#include <QObject>
#include <QString>
#include <QWidget>

class NativeShell : public QObject {
  Q_OBJECT
  Q_PROPERTY(QString bootstrapToken READ getBootstrapToken WRITE setBootstrapToken NOTIFY bootstrapTokenChanged)
  Q_PROPERTY(bool trayVisible READ trayVisible WRITE setTrayVisible NOTIFY trayVisibleChanged)
  Q_PROPERTY(bool trayPreviewEnabled READ trayPreviewEnabled WRITE setTrayPreviewEnabled NOTIFY trayPreviewEnabledChanged)

 public:
  explicit NativeShell(QString bootstrapToken, QWidget *parentWindow = nullptr,
                       QObject *parent = nullptr);

  void setBootstrapToken(const QString &token);
  void setStartInBackground(bool background) { m_startInBackground = background; }
  void configureWindowChrome();

 public slots:
  QString getBootstrapToken() const;
  bool trayVisible() const;
  bool trayPreviewEnabled() const;
  QString pickProjectDirectory();
  bool openUserSkillsDirectory();
  bool openApplicationSkillsDirectory();
  void beginWindowMove();
  void minimizeWindow();
  void hideWindow();
  void applyStartupWindowMode(const QString &mode);
  bool setLaunchAtLogin(bool enabled);
  void setTrayVisible(bool visible);
  void setTrayPreviewEnabled(bool enabled);
  void saveWindowState() const;
  void quitApp();

 signals:
  void bootstrapTokenChanged(const QString &token);
  void trayVisibleChanged(bool visible);
  void trayPreviewEnabledChanged(bool enabled);
  void quitRequested();

 private:
  QString m_bootstrapToken;
  QWidget *m_parentWindow;
  bool m_startInBackground = false;
  bool m_trayVisible = true;
  bool m_trayPreviewEnabled = true;
};
