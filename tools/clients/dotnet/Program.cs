// The smoke scenario through the .NET client: reset, create an expectation, send a matching request, verify it,
// clear it, reset. Any mismatch throws and the process exits 1.
using MockServer.Client;
using MockServer.Client.Models;

var host = Environment.GetEnvironmentVariable("MS_HOST") ?? "localhost";
var port = int.Parse(Environment.GetEnvironmentVariable("MS_PORT") ?? "1080");

using var http = new HttpClient();
async Task<(int, string)> Get(string path)
{
    var res = await http.GetAsync($"http://{host}:{port}{path}");
    return ((int)res.StatusCode, await res.Content.ReadAsStringAsync());
}

using var client = new MockServerClient(host, port);
await client.ResetAsync();
client
    .When(HttpRequest.Request().WithMethod("GET").WithPath("/smoke/dotnet"))
    .Respond(HttpResponse.Response().WithStatusCode(200).WithBody("world"));
var (status, body) = await Get("/smoke/dotnet");
if (status != 200 || body != "world") throw new Exception($"matching request: {status} {body}");
await client.VerifyAsync(HttpRequest.Request().WithPath("/smoke/dotnet"), VerificationTimes.ExactlyTimes(1));
await client.ClearAsync(HttpRequest.Request().WithPath("/smoke/dotnet"));
(status, body) = await Get("/smoke/dotnet");
if (status == 200 && body == "world") throw new Exception($"cleared expectation: {status}");
await client.ResetAsync();
Console.WriteLine("dotnet client: ok");
