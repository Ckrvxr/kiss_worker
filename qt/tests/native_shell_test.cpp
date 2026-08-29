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
    QWidget widget;
    NativeShell shell(QStringLiteral("token"), &widget);
    widget.show();
    QVERIFY(widget.isVisible());

    shell.hideWindow();
    QVERIFY(!widget.isVisible());
  }
};

QTEST_MAIN(NativeShellTest)
#include "native_shell_test.moc"
