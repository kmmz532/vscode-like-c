CC = likec cc

app.wasm: make-main.o make-helper.o
	$(CC) make-main.o make-helper.o -o app.wasm

make-main.o: make-main.c make-answer.h
	$(CC) -c make-main.c -I. -o make-main.o

make-helper.o: make-helper.c make-answer.h
	$(CC) -c make-helper.c -I. -o make-helper.o

.PHONY: clean
clean:
	rm -f make-main.o make-helper.o app.wasm
