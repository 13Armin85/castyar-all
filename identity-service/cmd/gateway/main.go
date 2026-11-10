package main

import (
	"castyar/identity-service/internal/webapi"
	"context"
	"errors"
	"google.golang.org/grpc"
	"google.golang.org/grpc/credentials/insecure"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"
)

func main() {
	address := os.Getenv("IDENTITY_UPSTREAM")
	if address == "" {
		address = "identity-api:50051"
	}
	conn, err := grpc.NewClient(address, grpc.WithTransportCredentials(insecure.NewCredentials()))
	if err != nil {
		log.Fatal(err)
	}
	defer conn.Close()
	id, token := os.Getenv("IDENTITY_WEB_SERVICE_ID"), os.Getenv("IDENTITY_WEB_HEALTH_TOKEN")
	if id == "" || len(token) < 20 {
		log.Fatal("dedicated consumer health credentials are required")
	}
	server := &http.Server{Addr: ":8082", Handler: webapi.New(conn, webapi.Config{ConsumerID: id, HealthToken: token, ArchivePath: "/handover/identity-grpc-partner-app.zip", CAPath: "/handover/ca.crt"}), ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 15 * time.Second, WriteTimeout: 20 * time.Second, IdleTimeout: 60 * time.Second, MaxHeaderBytes: 16384}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	go func() {
		<-ctx.Done()
		shutdown, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		_ = server.Shutdown(shutdown)
	}()
	log.Print("identity JSON gateway listening on :8082")
	if err = server.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
		log.Fatal(err)
	}
}
