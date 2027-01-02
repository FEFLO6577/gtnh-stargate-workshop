"""Qt desktop client. One private simulation process per game window."""
import os, sys, tempfile, subprocess, time
from pathlib import Path

# Prevent Chromium DirectComposition swapchain flicker on frameless Windows QtWebEngine windows
if sys.platform == 'win32':
    flags = os.environ.get('QTWEBENGINE_CHROMIUM_FLAGS', '')
    if '--disable-direct-composition' not in flags:
        os.environ['QTWEBENGINE_CHROMIUM_FLAGS'] = (flags + ' --disable-direct-composition').strip()

from PySide6.QtCore import Qt, QTimer, QUrl, QEvent
from PySide6.QtGui import QIcon, QShortcut, QDesktopServices
from PySide6.QtWidgets import QApplication, QWidget, QVBoxLayout, QHBoxLayout, QPushButton, QLabel, QMessageBox
from PySide6.QtWebEngineWidgets import QWebEngineView
from PySide6.QtWebEngineCore import QWebEngineProfile, QWebEnginePage

ROOT = Path(sys.executable).parent if getattr(sys,'frozen',False) else Path(os.environ['GTNH_DEV_ROOT'])
TEST = os.getenv('GTNH_QT_CAPTURE')
STYLE = """
QWidget {background:#202125;color:#f6f6f1;font:13px "Microsoft YaHei UI";}
#bar{background:#202125;border-bottom:2px solid #ffea00;}
#brand{font:bold 15px "Microsoft YaHei UI";color:white}
#edition{color:#a6a8ac;font:bold 11px Consolas}
#signal{color:#32c37a;font:bold 11px Consolas;padding:0 6px}
#signal.paused{color:#e59f1a}
QPushButton{background:transparent;color:#e6e6e2;border:0;padding:0 12px}
QPushButton:hover{background:#45464a;color:white}
#exit:hover{background:#d13b35}
#save{background:#ffea00;color:#151619;border-radius:13px;font-weight:bold}
#save:hover{background:#fff379}
#save:disabled{background:#606167;color:#ccc}
#loading{font:bold 18px "Microsoft YaHei UI";color:#ffea00}
"""
class Window(QWidget):
    def __init__(self):
        super().__init__()
        self.setWindowTitle("格雷星门工坊")
        self.setWindowIcon(QIcon(str(ROOT/'engine/game.ico')))
        self.setWindowFlags(Qt.WindowType.Window | Qt.WindowType.FramelessWindowHint |
                            Qt.WindowType.WindowMinMaxButtonsHint)
        self.setMinimumSize(810,490)
        area=self.screen().availableGeometry()
        self.resize(min(1420,int(area.width()*.91)),min(860,int(area.height()*.9)))
        self.move(area.center()-self.rect().center())
        self.setStyleSheet(STYLE)
        self.outer=QVBoxLayout(self)
        self.outer.setContentsMargins(4,4,4,4)
        self.outer.setSpacing(0)
        self.bar=QWidget(objectName='bar')
        self.bar.setFixedHeight(42)
        self.bar.setCursor(Qt.ArrowCursor)
        self.outer.addWidget(self.bar)
        row=QHBoxLayout(self.bar)
        row.setContentsMargins(10,0,0,2)
        row.setSpacing(6)
        logo=QLabel()
        logo.setPixmap(self.windowIcon().pixmap(24,24))
        row.addWidget(logo)
        row.addWidget(QLabel('格雷星门工坊',objectName='brand'))
        row.addSpacing(6)
        row.addWidget(QLabel('STARGATE   /   1.17.0',objectName='edition'))
        row.addStretch()
        self.state=QLabel('●  BOOT',objectName='signal')
        row.addWidget(self.state)
        def button(text,name,tip,fn,width):
            b=QPushButton(text,objectName=name)
            b.setToolTip(tip)
            b.setFixedSize(width,26 if name=='save' else 36)
            b.setFocusPolicy(Qt.FocusPolicy.NoFocus)
            b.clicked.connect(fn)
            row.addWidget(b)
            return b
        button('存档目录','folder','打开 saves 文件夹',self.folder,80)
        self.save=button('保存','save','保存进度  Ctrl+S',self.save_game,68)
        self.save.setEnabled(False)
        row.addSpacing(10)
        button('─','min','最小化',self.showMinimized,42)
        self.zoom=button('□','max','最大化或还原',self.maximize,42)
        button('✕','exit','保存并退出',self.close,42)
        self.loading=QLabel('正在启动工厂   /   INITIALIZING',objectName='loading')
        self.loading.setAlignment(Qt.AlignmentFlag.AlignCenter)
        self.outer.addWidget(self.loading,1)
        self.web=QWebEngineView()
        self.profile=QWebEngineProfile('gtnh_stargate',self)
        web_dir=ROOT/'saves'/'.web'
        if not TEST:
            web_dir.mkdir(parents=True,exist_ok=True)
            self.profile.setPersistentStoragePath(str(web_dir/'storage'))
            self.profile.setCachePath(str(web_dir/'cache'))
            self.profile.setHttpCacheType(QWebEngineProfile.HttpCacheType.DiskHttpCache)
        self.web_page=QWebEnginePage(self.profile,self.web)
        self.web.setPage(self.web_page)
        self.web.setCursor(Qt.ArrowCursor)
        self.web.setContextMenuPolicy(Qt.ContextMenuPolicy.NoContextMenu)
        self.outer.addWidget(self.web,1)
        self.web.hide()
        self.web.loadFinished.connect(self.loaded)
        self.status_timer=QTimer(self)
        self.status_timer.timeout.connect(self.sync_status)
        self._last_status=None
        self._last_edge=Qt.Edge(0)
        self.process=None
        self.closing=False
        self.connected=False
        self.session=tempfile.TemporaryDirectory()
        self.urlfile=Path(self.session.name)/'url.txt'
        self.setMouseTracking(True)
        QApplication.instance().installEventFilter(self)
        QShortcut('Ctrl+S',self,activated=self.save_game)
        QShortcut('F11',self,activated=self.fullscreen)
        QTimer.singleShot(0,self.launch)

    def folder(self):
        QDesktopServices.openUrl(QUrl.fromLocalFile(str(ROOT/'saves')))

    def launch(self):
        try:
            (ROOT/'saves').mkdir(exist_ok=True)
            self.process=subprocess.Popen([str(ROOT/'engine/GTNH-WebUI.exe')],cwd=ROOT,
                env=dict(os.environ,GTNH_QT_SESSION=self.session.name,GTNH_QT_PID=str(os.getpid())),
                creationflags=subprocess.CREATE_NO_WINDOW)
        except OSError as e:
            self.fail(str(e))
            return
        self.started=time.monotonic()
        self.poll()

    def fail(self,msg):
        if TEST: Path(TEST+'.error').write_text(msg,encoding='utf8')
        else: QMessageBox.warning(self,'格雷星门工坊',msg)
        self.close()

    def poll(self):
        if self.closing:return
        if self.process.poll() is not None:
            self.fail('模拟引擎已退出，请检查是否重复启动，或查看 saves/error.log。')
            return
        if not self.connected:
            if self.urlfile.exists():
                url=self.urlfile.read_text(encoding='utf8')
                if url.startswith('http://127.0.0.1:') and url.endswith('/index.html'):
                    self.connected=True
                    self.web.load(QUrl(url))
            if time.monotonic()-self.started>45:
                self.fail('启动超时')
                return
        QTimer.singleShot(1000 if self.connected else 100,self.poll)

    def sync_status(self):
        if self.closing or not self.connected:return
        self.web.page().runJavaScript(
            "(() => { const b = document.getElementById('pauseBtn'); return !b ? 'LOCAL' : (b.dataset.icon === 'play' ? 'PAUSED' : 'RUNNING'); })()",
            0,self._apply_status)

    def _apply_status(self,st):
        if self.closing or st==self._last_status:return
        self._last_status=st
        if st=='PAUSED':
            self.state.setText('●  PAUSED')
            self.state.setStyleSheet('color:#e59f1a;font:bold 11px Consolas;padding:0 6px')
        elif st=='RUNNING':
            self.state.setText('●  RUNNING')
            self.state.setStyleSheet('color:#32c37a;font:bold 11px Consolas;padding:0 6px')
        else:
            self.state.setText('●  LOCAL')
            self.state.setStyleSheet('color:#ffeb00;font:bold 11px Consolas;padding:0 6px')

    def loaded(self,ok):
        if not ok:
            self.fail('本地界面加载失败')
            return
        self.web.page().runJavaScript("""
          document.documentElement.classList.add('is-desktop','is-qt');
          const h=document.querySelector('.hud');
          const tier=document.querySelector('#hudTierPill');
          if(h && tier && !h.querySelector('.hud-qt-tier')){
            const wrap=document.createElement('div');
            wrap.className='hud-qt-tier';
            wrap.append(tier);
            h.prepend(wrap);
          }
          if(window.GTBridge)window.GTBridge.getSnapshot();
        """)
        self.state.setText('●  RUNNING')
        self.state.setStyleSheet('color:#32c37a;font:bold 11px Consolas;padding:0 6px')
        self.loading.hide()
        self.web.show()
        self.web.setFocus()
        QTimer.singleShot(450,lambda:self.web.page().runJavaScript("document.getElementById('centerBtn').click()"))
        self.status_timer.start(1200)
        self.save.setEnabled(True)
        if TEST:
            QTimer.singleShot(3200,self.capture)

    def capture(self):
        self.save_game()
        self.web.page().runJavaScript("JSON.parse(GTBridge.getSnapshot()).nodes.length",0,
            lambda count:Path(TEST+'.log').write_text(str(count)))
        QTimer.singleShot(700,lambda:self.grab().save(TEST))
        QTimer.singleShot(1400,self.close)

    def save_game(self):
        if self.save.isEnabled():
            self.web.page().runJavaScript("GTBridge.saveNow()",0,self.saved)

    def saved(self,result):
        if self.closing:return
        self.save.setText('已保存' if result=='ok' else '失败')
        QTimer.singleShot(1700,lambda:self.save.setText('保存'))

    def maximize(self):
        if self.isMaximized():self.showNormal()
        else:self.showMaximized()
        self.zoom.setText('❐' if self.isMaximized() else '□')

    def fullscreen(self):
        if self.isFullScreen():
            self.bar.show()
            self.showMaximized() if self.was_max else self.showNormal()
            self.outer.setContentsMargins(4,4,4,4)
        else:
            self.was_max=self.isMaximized()
            self.bar.hide()
            self.outer.setContentsMargins(0,0,0,0)
            self.showFullScreen()

    def eventFilter(self,obj,e):
        # Chromium dispatches these to an internal child of the web view.
        if e.type()==QEvent.Type.Wheel and e.modifiers() & Qt.ControlModifier:
            e.accept()
            return True
        if e.type() in (QEvent.Type.ShortcutOverride,QEvent.Type.KeyPress,QEvent.Type.KeyRelease):
            if e.modifiers() & Qt.ControlModifier and e.key() in (
                    Qt.Key_Plus, Qt.Key_Equal, Qt.Key_Minus, Qt.Key_Underscore, Qt.Key_0):
                e.accept()
                return True
        if e.type() not in (QEvent.Type.MouseButtonPress,QEvent.Type.MouseButtonDblClick,QEvent.Type.MouseMove):
            return False
        if obj is self and not (self.isMaximized() or self.isFullScreen()):
            x,y=e.position().toTuple()
            edge=Qt.Edge(0)
            if x<5:edge|=Qt.Edge.LeftEdge
            if x>=self.width()-5:edge|=Qt.Edge.RightEdge
            if y<5:edge|=Qt.Edge.TopEdge
            if y>=self.height()-5:edge|=Qt.Edge.BottomEdge
            if edge!=self._last_edge:
                self._last_edge=edge
                if edge:
                    cursors={1:Qt.SizeVerCursor,2:Qt.SizeHorCursor,4:Qt.SizeHorCursor,8:Qt.SizeVerCursor}
                    self.setCursor(cursors.get(edge.value,Qt.SizeFDiagCursor if edge.value in (3,12) else Qt.SizeBDiagCursor))
                else:self.unsetCursor()
            if edge and e.type()==QEvent.Type.MouseButtonPress:return self.windowHandle().startSystemResize(edge)
        if obj is self.bar or (isinstance(obj,QLabel) and obj.parent() is self.bar):
            if e.button()==Qt.LeftButton:
                if e.type()==QEvent.Type.MouseButtonDblClick:self.maximize();return True
                if e.type()==QEvent.Type.MouseButtonPress:return self.windowHandle().startSystemMove()
        return False

    def closeEvent(self,e):
        self.closing=True
        self.status_timer.stop()
        if self.process and self.process.poll() is None and self.connected:
            self.web.page().runJavaScript("navigator.sendBeacon('./api/close','[]')")
        self.session.cleanup()
        e.accept()

app=QApplication(sys.argv)
app.setApplicationName('GTNH-Stargate-Qt')
window=Window()
window.show()
sys.exit(app.exec())
