// The smoke scenario through the Go client: reset, create an expectation, send a matching request, verify it, clear
// it, reset. Any mismatch exits 1.
package main

import (
	"fmt"
	"io"
	"net/http"
	"os"
	"strconv"

	mockserver "github.com/mock-server/mockserver-monorepo/mockserver-client-go/v9"
)

func get(host string, port int, path string) (int, string, error) {
	res, err := http.Get(fmt.Sprintf("http://%s:%d%s", host, port, path))
	if err != nil {
		return 0, "", err
	}
	defer res.Body.Close()
	body, err := io.ReadAll(res.Body)
	return res.StatusCode, string(body), err
}

func run() error {
	host := os.Getenv("MS_HOST")
	if host == "" {
		host = "localhost"
	}
	port := 1080
	if p := os.Getenv("MS_PORT"); p != "" {
		port, _ = strconv.Atoi(p)
	}
	client := mockserver.New(host, port)
	if err := client.Reset(); err != nil {
		return fmt.Errorf("reset: %w", err)
	}
	if _, err := client.When(
		mockserver.Request().Method("GET").Path("/smoke/go"),
	).Respond(
		mockserver.Response().StatusCode(200).Body("world"),
	); err != nil {
		return fmt.Errorf("create expectation: %w", err)
	}
	status, body, err := get(host, port, "/smoke/go")
	if err != nil || status != 200 || body != "world" {
		return fmt.Errorf("matching request: %d %q %v", status, body, err)
	}
	if err := client.Verify(mockserver.Request().Path("/smoke/go"), mockserver.ExactlyTimes(1)); err != nil {
		return fmt.Errorf("verify: %w", err)
	}
	if err := client.Clear(mockserver.Request().Path("/smoke/go"), mockserver.ClearAll); err != nil {
		return fmt.Errorf("clear: %w", err)
	}
	status, body, err = get(host, port, "/smoke/go")
	if err != nil || (status == 200 && body == "world") {
		return fmt.Errorf("cleared expectation: %d %v", status, err)
	}
	if err := client.Reset(); err != nil {
		return fmt.Errorf("reset: %w", err)
	}
	fmt.Println("go client: ok")
	return nil
}

func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
