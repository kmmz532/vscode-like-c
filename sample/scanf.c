#include <stdio.h>

int main(void) {
    int value;

    printf("Number: ");
    fflush(stdout);
    if (scanf("%d", &value) != 1) {
        fprintf(stderr, "Expected an integer.\n");
        return 1;
    }

    printf("Value: %d\n", value);
    return 0;
}
