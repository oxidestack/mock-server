<?php
// The smoke scenario through mock-server/mockserver-client (Packagist): reset, create an expectation, send a
// matching request, verify it, clear it, reset. Any mismatch throws and the process exits 1.
require __DIR__ . '/vendor/autoload.php';

use MockServer\HttpRequest;
use MockServer\HttpResponse;
use MockServer\MockServerClient;
use MockServer\VerificationTimes;

$host = getenv('MS_HOST') ?: 'localhost';
$port = (int) (getenv('MS_PORT') ?: 1080);

function get(string $host, int $port, string $path): array
{
    $res = (new GuzzleHttp\Client(['http_errors' => false, 'timeout' => 10]))->get("http://$host:$port$path");
    return [$res->getStatusCode(), (string) $res->getBody()];
}

$client = new MockServerClient($host, $port);
$client->reset();
$client
    ->when(HttpRequest::request()->method('GET')->path('/smoke/php'))
    ->respond(HttpResponse::response()->statusCode(200)->body('world'));
[$status, $body] = get($host, $port, '/smoke/php');
if ($status !== 200 || $body !== 'world') {
    throw new RuntimeException("matching request: $status $body");
}
$client->verify(HttpRequest::request()->path('/smoke/php'), VerificationTimes::exactly(1));
$client->clear(HttpRequest::request()->path('/smoke/php'));
[$status, $body] = get($host, $port, '/smoke/php');
if ($status === 200 && $body === 'world') {
    throw new RuntimeException("cleared expectation: $status");
}
$client->reset();
echo "php client: ok\n";
