from pathlib import Path
import textwrap
from PySide6.QtCore import QEvent,Qt,QPoint,QPointF
from PySide6.QtGui import QWheelEvent,QKeyEvent
s=Path('desktop/window.py').read_text(encoding='utf8')
exec(textwrap.dedent(s[s.index('    def eventFilter'):s.index('    def closeEvent')]))
def check(event,want):
 event.ignore()
 assert bool(eventFilter(None,None,event))==want
 assert event.isAccepted()==want
for mod in [Qt.NoModifier,Qt.ControlModifier]:
 ctrl=mod==Qt.ControlModifier
 for key in [Qt.Key_Plus, Qt.Key_Equal, Qt.Key_Minus,Qt.Key_Underscore,Qt.Key_0,Qt.Key_S,Qt.Key_K]:
  for kind in (QEvent.ShortcutOverride,QEvent.KeyPress,QEvent.KeyRelease):
   check(QKeyEvent(kind,key,mod),ctrl and key not in [Qt.Key_S,Qt.Key_K])
 for d in [-120,120]:
  check(QWheelEvent(QPointF(),QPointF(),QPoint(),QPoint(0,d),Qt.NoButton,mod,Qt.ScrollUpdate,False),ctrl)
print('Qt shortcut and wheel filter OK')
