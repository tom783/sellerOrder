"""Caddy 경계만 검증하는 합성 upstream. 앱·외부 판매처를 실행하지 않는다."""
import base64
import hashlib
import json
import socket
import sys
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.error import HTTPError
from urllib.error import URLError
from urllib.request import Request
from urllib.request import urlopen

GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11'


def accept_key(key):
    return base64.b64encode(hashlib.sha1((key + GUID).encode()).digest()).decode()


def wait(port):
    paths = {'web': '/health', 'worker': '/v1/runner/ready'}
    deadline = time.monotonic() + 30
    while True:
        pending = {}
        for role, path in paths.items():
            try:
                with urlopen(f'http://127.0.0.1:{port}{path}', timeout=1) as response:
                    if json.load(response) != {'service': role, 'path': path}:
                        pending[role] = '응답 내용 불일치'
            except (OSError, URLError, ValueError) as error:
                pending[role] = str(error)
        if not pending:
            print('web·worker 대역 준비 확인')
            return
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            for role, reason in pending.items():
                print(f'{role} 대역 준비 시간 초과: {reason}', file=sys.stderr)
            raise SystemExit(1)
        time.sleep(min(1, remaining))


class Fixture(BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'

    def do_GET(self):
        if self.headers.get('Upgrade', '').lower() == 'websocket':
            self.send_response(101)
            self.send_header('Upgrade', 'websocket')
            self.send_header('Connection', 'Upgrade')
            self.send_header('Sec-WebSocket-Accept', accept_key(self.headers['Sec-WebSocket-Key']))
            self.end_headers()
            opcode, length = self.rfile.read(2)
            assert opcode == 0x81 and length == 0x82
            mask = self.rfile.read(4)
            payload = self.rfile.read(2)
            decoded = bytes(byte ^ mask[i % 4] for i, byte in enumerate(payload))
            self.wfile.write(b'\x81\x02' + decoded)
            self.wfile.flush()
            self.close_connection = True
            return
        data = {'service': sys.argv[2], 'path': self.path}
        if self.headers.get('Referer') is not None:
            data['referer'] = self.headers['Referer']
        body = json.dumps(data).encode()
        self.send_response(200)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)


def test(port):
    paths = [('/', 'web'), ('/health', 'web'), ('/v1/products?limit=2', 'web'),
             ('/v1/runner/jobs?cursor=abc', 'worker'), ('/v1/webhooks/kakao', 'worker'),
             ('/v1/runners/example', 'web'), ('/v1/webhook/example', 'web')]
    for path, role in paths:
        with urlopen(f'http://127.0.0.1:{port}{path}', timeout=5) as response:
            assert json.load(response) == {'service': role, 'path': path}, path
        print(f'{path} → {role}')
    path = '/v1/home/tasks?limit=1'
    referer = f'http://127.0.0.1:{port}/home?task=sale%3Asynthetic-listing-name-caddy'
    request = Request(f'http://127.0.0.1:{port}{path}', headers={'Referer': referer})
    with urlopen(request, timeout=5) as response:
        assert response.status == 200 and response.headers.get_content_type() == 'application/json'
        assert json.load(response) == {'service': 'web', 'path': path, 'referer': referer}
    for path in ['/internal', '/internal/credentials', '/v1/internal', '/v1/internal/test']:
        try:
            urlopen(f'http://127.0.0.1:{port}{path}', timeout=5)
        except HTTPError as error:
            assert error.code == 404, path
        else:
            raise AssertionError(f'내부 경로가 공개됨: {path}')
    with socket.create_connection(('127.0.0.1', int(port)), timeout=5) as connection:
        key = base64.b64encode(b'sellerorder-ci-17').decode()
        connection.sendall((f'GET /v1/runner/signals HTTP/1.1\r\nHost: localhost\r\n'
                            f'Upgrade: websocket\r\nConnection: Upgrade\r\n'
                            f'Sec-WebSocket-Key: {key}\r\nSec-WebSocket-Version: 13\r\n\r\n').encode())
        header = b''
        while not header.endswith(b'\r\n\r\n'):
            byte = connection.recv(1)
            assert byte, 'WebSocket 헤더를 받기 전에 연결 종료'
            header += byte
        assert b' 101 ' in header and accept_key(key).encode() in header, header
        mask = b'ci17'
        connection.sendall(b'\x81\x82' + mask + bytes(byte ^ mask[i] for i, byte in enumerate(b'ok')))
        received = b''
        while len(received) < 4:
            byte = connection.recv(4 - len(received))
            assert byte, 'WebSocket 프레임을 받기 전에 연결 종료'
            received += byte
        assert received == b'\x81\x02ok', received
        print('WebSocket 업그레이드·프레임 왕복 통과')


if __name__ == '__main__':
    if sys.argv[1] == 'serve':
        ThreadingHTTPServer(('0.0.0.0', 8080), Fixture).serve_forever()
    elif sys.argv[1] == 'wait':
        wait(sys.argv[2])
    else:
        test(sys.argv[2])
