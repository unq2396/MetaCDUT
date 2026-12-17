import os,json,urllib.request,urllib.parse,ipaddress,threading
from pathlib import Path
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
from functools import partial
root=Path(__file__).resolve().parent
key_dir=Path(os.getenv('CDUT_PRIVATE',root/'private'))
secret=key_dir/'service.key'
key=os.getenv('AMAP_KEY') or (secret.read_text(encoding='utf-8-sig').strip() if secret.exists() else '')
def amap(endpoint,**params):
    if not key:raise ValueError('未配置高德服务')
    url='https://restapi.amap.com/'+endpoint+'?'+urllib.parse.urlencode(dict(params,key=key))
    with urllib.request.urlopen(url,timeout=8) as r:d=json.load(r)
    if d.get('status')!='1':raise ValueError('高德服务暂不可用 '+str(d.get('infocode','')))
    return d
def point(s):
    x,y=map(float,s.split(','))
    if not inside(x,y,campus_polygon()):raise ValueError('请选择校内起点和终点')
    return f'{x:.6f},{y:.6f}'

def campus_polygon():
    return json.loads((root/'public/boundary.json').read_bytes())

def inside(x,y,ring):
    hit=False
    a,b=ring[-1]
    for c,d in ring:
        cross=(x-a)*(d-b)-(y-b)*(c-a)
        if abs(cross)<1e-15 and min(a,c)<=x<=max(a,c) and min(b,d)<=y<=max(b,d):
            return True
        if (b>y)!=(d>y) and (cross<0)==(d>b):
            hit=not hit
        a,b=c,d
    return hit

def search_campus(query):
    ring=campus_polygon()
    xs,ys=zip(*ring)
    bounds=f'{min(xs):.6f},{max(ys):.6f}|{max(xs):.6f},{min(ys):.6f}'
    data=amap('v5/place/polygon',polygon=bounds,keywords=query[:40],page_size=25)
    results=[]
    for p in data['pois']:
        try:
            x,y=map(float,str(p.get('location','')).split(','))
        except ValueError:
            continue
        if min(xs)<=x<=max(xs) and min(ys)<=y<=max(ys) and inside(x,y,ring):
            results.append(dict(name=p['name'],category='高德',lng=x,lat=y))
    return results[:12]
class App(SimpleHTTPRequestHandler):
    def log_message(self,*args):pass
    def end_headers(self):
        if self.path.startswith(('/dom/','/tiles/')):self.send_header('Cache-Control','public,max-age=3600')
        else:self.send_header('Cache-Control','no-store')
        super().end_headers()
    def sdk(self,u):
        try:
            js=(key_dir/'js.key').read_text(encoding='utf-8-sig').strip()
            code=(key_dir/'js.secret').read_text(encoding='utf-8-sig').strip()
            if not js or not code or js==key:return self.send_error(503)
            if u.path=='/amap-web.json':
                body=json.dumps(dict(key=js,proxy=True)).encode()
                mime='application/json'
            else:
                path=u.path.removeprefix('/_AMapService')
                q=dict(urllib.parse.parse_qsl(u.query))
                if q.get('key')!=js or '..' in path or not path.startswith(('/v4/map/styles','/v3/vectormap','/v3/log/init','/v3/config','/v3/map','/v4/map/hotspot','/v3/place/detail')):
                    return self.send_error(403)
                host='webapi.amap.com' if path.startswith('/v4/map/styles') else 'restapi.amap.com'
                q['jscode']=code
                with urllib.request.urlopen('https://'+host+path+'?'+urllib.parse.urlencode(q),timeout=8) as r:
                    body=r.read()
                    mime=r.headers.get_content_type()
        except Exception:return self.send_error(503)
        self.send_response(200)
        self.send_header('Content-Type',mime)
        self.send_header('Cache-Control','no-store')
        self.end_headers()
        self.wfile.write(body)
    def do_GET(self):
        u=urllib.parse.urlsplit(self.path)
        if u.path=='/amap-web.json' or u.path.startswith('/_AMapService/'):
            return self.sdk(u)
        if not u.path.startswith('/api/'):return super().do_GET()
        q=dict(urllib.parse.parse_qsl(u.query))
        try:
            if u.path=='/api/walk':
                d=amap('v3/direction/walking',origin=point(q['from']),destination=point(q['to']))
                out=d['route']['paths'][0]
            elif u.path=='/api/search':
                out=search_campus(q['q'])
            else:return self.send_error(404)
        except ValueError as e:out={'error':str(e) if str(e).startswith(('请','高德','未配置')) else '坐标或结果无效'}
        except (KeyError,IndexError):out={'error':'未找到步行路线，请更换起终点'}
        except Exception:out={'error':'无法连接高德，请检查网络后重试'}
        body=json.dumps(out,ensure_ascii=False).encode()
        self.send_response(200)
        self.send_header('Content-Type','application/json;charset=utf-8')
        self.send_header('Content-Length',str(len(body)))
        self.end_headers()
        self.wfile.write(body)
class CampusLAN(ThreadingHTTPServer):
    def verify_request(self, request, client_address):
        return ipaddress.ip_address(client_address[0]) in self.subnet

if __name__=='__main__':
    handler=partial(App,directory=str(root/'public'))
    port=int(os.getenv('CDUT_PORT','8765'))
    local=ThreadingHTTPServer(('127.0.0.1',port),handler)
    address=os.getenv('CDUT_WIFI','192.168.10.101/24')
    if address and address!='off':
        interface=ipaddress.IPv4Interface(address)
        try:
            wifi=CampusLAN((str(interface.ip),port),handler)
        except OSError as exc:
            print(f'Wi-Fi unavailable ({exc}). USB and localhost still available.')
        else:
            wifi.subnet=interface.network
            threading.Thread(target=wifi.serve_forever,daemon=True).start()
            print(f'Wi-Fi: http://{interface.ip}:{port}/')
    local.serve_forever()
