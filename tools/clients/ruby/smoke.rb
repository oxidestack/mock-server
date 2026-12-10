# The smoke scenario through the mockserver-client gem, 6.x and later: reset, create an expectation, send a
# matching request, verify it, clear it, reset. Any mismatch raises and the process exits 1.
require 'mockserver-client'
require 'net/http'

host = ENV.fetch('MS_HOST', 'localhost')
port = Integer(ENV.fetch('MS_PORT', '1080'))

def get(host, port, path)
  res = Net::HTTP.get_response(host, path, port)
  [res.code.to_i, res.body]
end

client = MockServer::Client.new(host, port)
client.reset
client.when(MockServer::HttpRequest.request(path: '/smoke/ruby').with_method('GET')).respond(
  MockServer::HttpResponse.response(body: 'world', status_code: 200)
)
status, body = get(host, port, '/smoke/ruby')
raise "matching request: #{status} #{body.inspect}" unless status == 200 && body == 'world'

client.verify(MockServer::HttpRequest.request(path: '/smoke/ruby'),
              times: MockServer::VerificationTimes.exactly(1))
client.clear(MockServer::HttpRequest.request(path: '/smoke/ruby'))
status, body = get(host, port, '/smoke/ruby')
raise "cleared expectation: #{status}" if status == 200 && body == 'world'

client.reset
puts 'ruby client: ok'
