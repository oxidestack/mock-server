# The smoke scenario through the mockserver-client gem 5.x, an OpenAPI-generated client with a different API from
# 6.x on: reset, create an expectation, send a matching request, verify it, clear it, reset. Any mismatch raises and
# the process exits 1.
# The 5.x gem calls URI.encode, which Ruby 3.0 removed: restore it, so that the scenario measures the server and not
# the gem's age.
require 'uri'
unless URI.respond_to?(:encode)
  module URI
    def self.encode(str)
      DEFAULT_PARSER.escape(str)
    end
  end
end
require 'mockserver-client'
require 'net/http'

host = ENV.fetch('MS_HOST', 'localhost')
port = Integer(ENV.fetch('MS_PORT', '1080'))

def get(host, port, path)
  res = Net::HTTP.get_response(host, path, port)
  [res.code.to_i, res.body]
end

MockServer.configure { |c| c.host = "#{host}:#{port}" }
control = MockServer::ControlApi.new
expectation_api = MockServer::ExpectationApi.new
verify_api = MockServer::VerifyApi.new

control.reset_put
expectation_api.expectation_put(
  MockServer::Expectation.new(
    http_request: MockServer::HttpRequest.new(method: 'GET', path: '/smoke/ruby'),
    http_response: MockServer::HttpResponse.new(status_code: 200, body: 'world')
  )
)
status, body = get(host, port, '/smoke/ruby')
raise "matching request: #{status} #{body.inspect}" unless status == 200 && body == 'world'

verify_api.verify_put(
  MockServer::Verification.new(
    http_request: MockServer::HttpRequest.new(method: 'GET', path: '/smoke/ruby'),
    times: MockServer::VerificationTimes.new(at_least: 1, at_most: 1)
  )
)
control.clear_put(MockServer::HttpRequest.new(path: '/smoke/ruby'))
status, body = get(host, port, '/smoke/ruby')
raise "cleared expectation: #{status}" if status == 200 && body == 'world'

control.reset_put
puts 'ruby client: ok'
