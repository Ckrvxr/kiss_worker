#include "MacWindowChrome.h"

#include <QWidget>

#import <AppKit/AppKit.h>

void applyMacOSWindowChrome(QWidget *widget) {
  if (!widget) return;

  NSView *nativeView = reinterpret_cast<NSView *>(widget->winId());
  NSWindow *nativeWindow = nativeView.window;
  if (!nativeWindow) return;

  nativeWindow.titlebarAppearsTransparent = YES;
  nativeWindow.titleVisibility = NSWindowTitleHidden;
  nativeWindow.styleMask |= NSWindowStyleMaskFullSizeContentView;
  nativeWindow.titlebarSeparatorStyle = NSTitlebarSeparatorStyleNone;
  nativeWindow.opaque = NO;
  nativeWindow.backgroundColor = [NSColor clearColor];
  nativeWindow.movableByWindowBackground = YES;
}
