# 사이트를 이 컴퓨터에서 열어 본다. "사이트 열기.cmd"를 더블클릭하면 실행된다.
import webbrowser
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

PORT = 8137


class Server(ThreadingHTTPServer):
    # 기본값 5로는 파일을 한꺼번에 많이 부르는 데모에서 연결이 거절된다.
    request_queue_size = 128


class Handler(SimpleHTTPRequestHandler):
    # 파일을 고치고 새로고침하면 바로 보이게 한다.
    def end_headers(self):
        self.send_header('Cache-Control', 'no-cache')
        super().end_headers()

    def log_message(self, *args):
        pass


server = Server(('127.0.0.1', PORT), partial(Handler, directory=Path(__file__).parent))
print(f'사이트 주소: http://localhost:{PORT}/')
print('이 창을 닫으면 사이트도 꺼집니다.')
webbrowser.open(f'http://localhost:{PORT}/')
server.serve_forever()
