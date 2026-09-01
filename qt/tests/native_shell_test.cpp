#include <QGuiApplication>
#include <QTest>
#include <QWidget>

#include "NativeShell.h"

class NativeShellTest : public QObject {
  Q_OBJECT

 private slots:
  void testProjectDirectoryPickerUsesAZeroArgumentSlot() {
    QVERIFY(NativeShell::staticMetaObject.indexOfMethod(
                "pickProjectDirectory()") >= 0);
    QCOMPARE(NativeShell::staticMetaObject.indexOfMethod(
                 "pickProjectDirectory(QJSValue)"),
             -1);
  }

  void testBootstrapToken() {
    QWidget widget;
    NativeShell shell(QStringLiteral("initial-token"), &widget);
    QCOMPARE(shell.getBootstrapToken(), QStringLiteral("initial-token"));

    shell.setBootstrapToken(QStringLiteral("updated-token"));
    QCOMPARE(shell.getBootstrapToken(), QStringLiteral("updated-token"));
  }

  void testWindowActions() {
    if (!hasDesktopWindowing()) {
      QSKIP("Window actions require a display server");
    }

    QWidget widget;
    NativeShell shell(QStringLiteral("token"), &widget);
    widget.show();
    QVERIFY(widget.isVisible());

    shell.hideWindow();
    QVERIFY(!widget.isVisible());
  }

  void testStartupWindowModeIsExposedToTheWebChannel() {
    QVERIFY(NativeShell::staticMetaObject.indexOfMethod(
                "applyStartupWindowMode(QString)") >= 0);
    QVERIFY(NativeShell::staticMetaObject.indexOfMethod(
                "setLaunchAtLogin(bool)") >= 0);
    QVERIFY(NativeShell::staticMetaObject.indexOfMethod(
                "saveWindowState()") >= 0);
    QVERIFY(NativeShell::staticMetaObject.indexOfMethod(
                "setTrayVisible(bool)") >= 0);
    QVERIFY(NativeShell::staticMetaObject.indexOfMethod(
                "setTrayPreviewEnabled(bool)") >= 0);
  }

  void testTrayPreferencesAreObservable() {
    QWidget widget;
    NativeShell shell(QStringLiteral("token"), &widget);

    QVERIFY(shell.trayVisible());
    QVERIFY(shell.trayPreviewEnabled());
    shell.setTrayVisible(false);
    shell.setTrayPreviewEnabled(false);
    QVERIFY(!shell.trayVisible());
    QVERIFY(!shell.trayPreviewEnabled());
  }

  void testMacOSWindowChromeUsesNativeTitleBar() {
    if (!hasDesktopWindowing()) {
      QSKIP("Native window chrome requires a display server");
    }

    QWidget widget;
    NativeShell shell(QStringLiteral("token"), &widget);

    shell.configureWindowChrome();

#if defined(Q_OS_MACOS)
    QVERIFY(widget.windowFlags().testFlag(Qt::ExpandedClientAreaHint));
    QVERIFY(widget.windowFlags().testFlag(Qt::NoTitleBarBackgroundHint));
    QVERIFY(!widget.windowFlags().testFlag(Qt::FramelessWindowHint));
#endif
  }

  void testWindowMoveIsExposedToTheWebChannel() {
    QVERIFY(NativeShell::staticMetaObject.indexOfMethod(
                "beginWindowMove()") >= 0);
  }

  void testSkillDirectoryActionsAreFixedZeroArgumentSlots() {
    QVERIFY(NativeShell::staticMetaObject.indexOfMethod(
                "openUserSkillsDirectory()") >= 0);
    QVERIFY(NativeShell::staticMetaObject.indexOfMethod(
                "openApplicationSkillsDirectory()") >= 0);
    QCOMPARE(NativeShell::staticMetaObject.indexOfMethod(
                 "openUserSkillsDirectory(QJSValue)"),
             -1);
    QCOMPARE(NativeShell::staticMetaObject.indexOfMethod(
                 "openApplicationSkillsDirectory(QJSValue)"),
             -1);
  }

 private:
  static bool hasDesktopWindowing() {
    return !QGuiApplication::screens().isEmpty() &&
           QGuiApplication::platformName() != QStringLiteral("offscreen");
  }
};

QTEST_MAIN(NativeShellTest)
#include "native_shell_test.moc"
