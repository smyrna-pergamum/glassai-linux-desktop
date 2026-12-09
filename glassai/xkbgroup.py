"""XKB group watcher for the GlassAI panel's keyboard indicator.

`python3 -m glassai.xkbgroup` talks to the X server through libX11 (ctypes, no
extra packages) and prints one line per change:

    group N     the active layout group changed (Alt+Shift etc.)
    map         the keymap was replaced (setxkbmap): re-read the layout list

Lines on stdin are commands:

    lock N      make group N the active one
"""

import ctypes
import ctypes.util
import os
import select
import sys

XkbUseCoreKbd = 0x0100
XkbNewKeyboardNotify = 0
XkbStateNotify = 2
XkbNamesNotify = 6
XkbNewKeyboardNotifyMask = 1 << 0
XkbStateNotifyMask = 1 << 2
XkbNamesNotifyMask = 1 << 6
XkbGroupStateMask = 1 << 4
XKB_TYPE_OFFSET = 40  # XkbAnyEvent.xkb_type on LP64 (int, ulong, Bool, Display*, Time)


def out(line):
    sys.stdout.write(line + "\n")
    sys.stdout.flush()


def main():
    name = ctypes.util.find_library("X11") or "libX11.so.6"
    try:
        x11 = ctypes.CDLL(name)
    except OSError:
        out("error libX11")
        return 1
    x11.XOpenDisplay.restype = ctypes.c_void_p
    x11.XOpenDisplay.argtypes = [ctypes.c_char_p]
    dpy = x11.XOpenDisplay(None)
    if not dpy:
        out("error display")
        return 1
    dpy = ctypes.c_void_p(dpy)
    opcode, event_base, error_base = ctypes.c_int(), ctypes.c_int(), ctypes.c_int()
    major, minor = ctypes.c_int(1), ctypes.c_int(0)
    if not x11.XkbQueryExtension(dpy, ctypes.byref(opcode), ctypes.byref(event_base), ctypes.byref(error_base), ctypes.byref(major), ctypes.byref(minor)):
        out("error xkb")
        return 1
    x11.XkbSelectEvents(dpy, XkbUseCoreKbd, XkbNewKeyboardNotifyMask | XkbNamesNotifyMask, XkbNewKeyboardNotifyMask | XkbNamesNotifyMask)
    x11.XkbSelectEventDetails(dpy, XkbUseCoreKbd, XkbStateNotify, ctypes.c_ulong(XkbGroupStateMask), ctypes.c_ulong(XkbGroupStateMask))
    x11.XFlush(dpy)

    state = ctypes.create_string_buffer(32)  # XkbStateRec, .group is byte 0
    event = ctypes.create_string_buffer(192)  # XEvent

    def group():
        x11.XkbGetState(dpy, XkbUseCoreKbd, state)
        return state.raw[0]

    last = group()
    out("group %d" % last)
    xfd = x11.XConnectionNumber(dpy)
    stdin_open = True
    while True:
        while x11.XPending(dpy):
            x11.XNextEvent(dpy, event)
            if ctypes.c_int.from_buffer(event, 0).value != event_base.value:
                continue
            kind = ctypes.c_int.from_buffer(event, XKB_TYPE_OFFSET).value
            if kind in (XkbNewKeyboardNotify, XkbNamesNotify):
                out("map")
            now = group()
            if now != last:
                last = now
                out("group %d" % now)
        fds = [xfd] + ([sys.stdin] if stdin_open else [])
        ready, _, _ = select.select(fds, [], [])
        if sys.stdin in ready:
            line = sys.stdin.readline()
            if not line:
                stdin_open = False  # parent gone: keep nothing alive for it
                return 0
            parts = line.split()
            if len(parts) == 2 and parts[0] == "lock" and parts[1].isdigit():
                x11.XkbLockGroup(dpy, XkbUseCoreKbd, int(parts[1]))
                x11.XFlush(dpy)


if __name__ == "__main__":
    try:
        sys.exit(main())
    except KeyboardInterrupt:
        sys.exit(0)
    except BrokenPipeError:
        os._exit(0)
